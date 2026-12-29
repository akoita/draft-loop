import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkspaceRecord } from "@draft-loop/storage";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createCanonicalCandidateProfileDerivationService } from "./candidate-profile-derivation.js";
import { createCanonicalCandidateProfilePersistenceService } from "./candidate-profile-persistence.js";
import {
  profileSectionReuseEnabled,
  profileSectionReuseSetting,
} from "./candidate-profile-section-reuse.js";
import { createTestKnowledge, openTestHistory } from "./embedded-test-support.js";

const createdAt = "2026-08-28T08:00:00.000Z";
const workspace: WorkspaceRecord = {
  id: "workspace-1",
  state: "collecting",
  createdAt,
  updatedAt: createdAt,
};

type Sections = Readonly<Record<string, readonly string[]>>;

function markdown(sections: Sections): string {
  return [
    "# Career",
    ...Object.entries(sections).map(
      ([title, lines]) => `## ${title}\n\n${lines.map((line) => `- ${line}`).join("\n")}`,
    ),
  ].join("\n\n");
}

describe("profile section reuse", () => {
  let directory: string;
  let storeRoot: string;
  let knowledgeBaseId: string;
  let storage: ReturnType<typeof openTestHistory>;
  let sent: string[];
  let failing: boolean;
  const knowledge = createTestKnowledge({ now: () => createdAt });

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "draft-loop-section-reuse-"));
    storeRoot = join(directory, "knowledge-store");
    storage = openTestHistory(join(directory, "workspace.db"));
    await storage.saveWorkspace(workspace);
    const initialized = await knowledge.initializeStore({ storeRoot, displayName: "Career" });
    knowledgeBaseId = initialized.knowledgeBases[0]?.id ?? "";
    sent = [];
    failing = false;
  });

  afterEach(async () => {
    await storage.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function write(name: string, text: string, sourceId?: string): Promise<string> {
    const sourcePath = join(directory, `${name}.md`);
    await writeFile(sourcePath, text, "utf8");
    if (sourceId !== undefined) {
      await knowledge.appendKnowledgeSourceFileVersion({
        storeRoot,
        knowledgeBaseId,
        sourceId,
        sourcePath,
      });
      return sourceId;
    }
    const written = await knowledge.importKnowledgeSourceFile({
      storeRoot,
      knowledgeBaseId,
      sourcePath,
    });
    return written.source.id;
  }

  /** The stand-in model takes one fact per list line and one per heading it is shown. */
  function service(sectionReuse: boolean) {
    return createCanonicalCandidateProfileDerivationService({
      persistence: createCanonicalCandidateProfilePersistenceService(storage),
      extractor: {
        extract: (request) => {
          if (failing) throw new Error("synthetic failure");
          sent.push(...request.sources.map((source) => source.text));
          const facts = request.sources.flatMap((source, index) =>
            [...source.text.matchAll(/^(?:- |#+ )(.+)$/gmu)].map((match, line) => ({
              key: `fact-${index}-${line}`,
              category: "achievement",
              field: "entry",
              value: match[1] ?? "",
              evidence: [{ sourceId: source.id, quote: match[0] }],
            })),
          );
          return { schemaVersion: 1, facts, issues: [] };
        },
      },
      extractionIdentity: {
        company: "mistral",
        modelId: "synthetic-model",
        promptTemplateVersion: "synthetic-extraction-v1",
      },
      knowledgeService: knowledge,
      now: () => createdAt,
      sectionReuse,
    });
  }

  const command = (profileId: string) => ({
    workspaceId: workspace.id,
    profileId,
    selections: [{ storeRoot, knowledgeBaseId }],
    allowProviderData: true as const,
  });
  const derive = async (sectionReuse = true, profileId = "profile-1") => {
    sent = [];
    return service(sectionReuse).deriveCanonicalCandidateProfile(command(profileId));
  };
  const values = (derived: Awaited<ReturnType<typeof derive>>) =>
    [...new Set(derived.profile.facts.map((fact) => fact.value))].sort();

  const career: Sections = {
    Acme: ["Led the billing rewrite", "Java"],
    Globex: ["Cut the build to 4 minutes", "Python"],
    Studies: ["MSc in Physics"],
  };

  it("is off by default", () => {
    expect(profileSectionReuseEnabled({})).toBe(false);
    expect(profileSectionReuseEnabled({ [profileSectionReuseSetting]: " On " })).toBe(true);
  });

  it("sends only the changed section, under its headings, and carries the other facts", async () => {
    const id = await write("career", markdown(career));
    const first = await derive();
    await write(
      "career",
      markdown({ ...career, Globex: ["Cut the build to 3 minutes", "Python"] }),
      id,
    );

    const estimate = await service(true).estimateCanonicalCandidateProfileDerivation(
      command("profile-1"),
    );
    const second = await derive();

    expect(sent).toEqual(["# Career\n\n## Globex\n\n- Cut the build to 3 minutes\n- Python"]);
    expect(estimate).toEqual(expect.objectContaining({ reusedSourceCount: 0 }));
    expect(values(second)).toEqual(
      values(first).map((value) => value.replace("4 minutes", "3 minutes")),
    );
    const [entry] = second.profile.candidateKnowledgeSelection?.entries ?? [];
    const version = entry?.sources[0]?.versionId;
    for (const fact of second.profile.facts) {
      expect(fact.provenance.map((reference) => reference.versionId)).toEqual([version]);
      expect(fact.provenance[0]?.quote).toBeDefined();
    }
    const kept = first.profile.facts.find((fact) => fact.value === "Led the billing rewrite");
    expect(second.profile.facts.map((fact) => fact.id)).toContain(kept?.id);
    expect(second.profile.issues.some((issue) => issue.severity === "error")).toBe(false);
  });

  it("calls no model when a section is only removed or moved", async () => {
    const id = await write("career", markdown(career));
    await derive();
    const { Acme = [], Studies = [] } = career;
    await write("career", markdown({ Studies, Acme }), id);

    const second = await derive();

    expect(sent).toEqual([]);
    expect(values(second)).toEqual([
      "Acme",
      "Career",
      "Java",
      "Led the billing rewrite",
      "MSc in Physics",
      "Studies",
    ]);
  });

  it("reads another section again when the removed words were also stated there", async () => {
    const id = await write("career", markdown({ ...career, Extra: ["Java", "Chess"] }));
    await derive();
    const { Acme: _acme, ...rest } = career;
    await write("career", markdown({ ...rest, Extra: ["Java", "Chess"] }), id);

    const second = await derive();

    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("Extra");
    expect(sent[0]).not.toContain("Globex");
    expect(values(second)).toContain("Java");
    expect(values(second)).not.toContain("Led the billing rewrite");
  });

  it("reads the whole source with the setting off, or after a failed extraction", async () => {
    const id = await write("career", markdown(career));
    await derive();
    const edited = markdown({ ...career, Studies: ["PhD in Physics"] });
    await write("career", edited, id);
    failing = true;
    await derive();
    failing = false;
    await write("career", markdown({ ...career, Studies: ["Diploma"] }), id);
    await derive();
    expect(sent).toEqual([expect.stringContaining("Acme")]);

    await write("career", edited, id);
    await derive(false);
    expect(sent).toEqual([expect.stringContaining("Acme")]);
  });

  it("ends with the facts of a whole reading over many edits of two sources", async () => {
    let seed = 7;
    const next = (below: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((seed / 2_147_483_648) * below);
    };
    const words = ["Java", "Python", "Led a team", "Cut cost by 20%", "Wrote the guide", "SQL"];
    const document = (owner: string): Record<string, string[]> =>
      Object.fromEntries(
        ["Acme", "Globex", "Initech", "Studies", "Extra"].map((title) => [
          `${title} ${owner}`,
          [`Joined ${title} ${owner}`, ...(next(3) === 0 ? [words[next(words.length)] ?? ""] : [])],
        ]),
      );
    const documents = [document("one"), document("two")];
    const ids = [
      await write("a", markdown(documents[0] ?? {})),
      await write("b", `${markdown(documents[1] ?? {})}\n`),
    ];
    await derive();
    let sentCharacters = 0;
    let wholeCharacters = 0;
    for (let step = 0; step < 25; step += 1) {
      const which = next(2);
      const edited = documents[which] ?? {};
      const titles = Object.keys(edited);
      const title = titles[next(titles.length)] ?? "Acme";
      if (next(4) === 0 && titles.length > 2) delete edited[title];
      else edited[title] = [words[next(words.length)] ?? "", `Edit ${step}`];
      await write(which === 0 ? "a" : "b", `${markdown(edited)}${"\n".repeat(which)}`, ids[which]);

      const partial = await derive();
      sentCharacters += sent.join("").length;
      const whole = await derive(false, `whole-${step}`);
      wholeCharacters += sent.join("").length;
      expect(values(partial)).toEqual(values(whole));
    }
    expect(sentCharacters).toBeLessThan(wholeCharacters / 2);
  }, 60_000);
});
