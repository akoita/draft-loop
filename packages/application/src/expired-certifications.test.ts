import type { AuthorAgent } from "@draft-loop/orchestrator";
import { type DraftArtifact, draftArtifactSchema } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import {
  type ExpiredCertification,
  expiredCertificationLeftOutCode,
  expiredCertificationNamedCode,
  expiredLabel,
  readExpiredCertifications,
  withExpiredCertificationCheck,
  withExpiredCertificationsChecked,
} from "./expired-certifications.js";

const ledger: ExpiredCertification = {
  name: "Certified Ledger Administrator",
  issuer: "Example Foundation",
  expiresOn: "2022-05",
  keep: false,
};
const kept = { ...ledger, keep: true };

/** One section per entry, one claim per line, as the drafting step returns them. */
function draft(
  sections: readonly (readonly [kind: string, ...lines: string[]])[],
  language = "en",
): DraftArtifact {
  const blocks = sections.map(([kind, ...lines], at) => ({
    id: `s${at}`,
    title: kind,
    kind,
    order: at,
    blocks: lines.map((text, line) => ({
      id: `b${at}-${line}`,
      type: "bullet",
      text,
      claimIds: [`c${at}-${line}`],
    })),
  }));
  return draftArtifactSchema.parse({
    schemaVersion: 1,
    id: "a1",
    version: 1,
    parentVersionId: null,
    createdAt: "2026-05-02T10:00:00.000Z",
    language,
    sections: blocks,
    claims: blocks.flatMap(({ id, blocks: lines }) =>
      lines.map((block) => ({
        id: block.claimIds[0],
        text: block.text,
        sectionId: id,
        blockId: block.id,
        substantive: true,
        status: "verified",
        evidence: [{ sourceId: "cv", sourcePath: "cv.md", excerpt: block.text }],
      })),
    ),
    decisions: [],
  });
}
const role = ["experience", "Ran the harbour's ledger."] as const;
const texts = ({ sections }: DraftArtifact) =>
  sections.flatMap(({ blocks }) => blocks.map(({ text }) => text));
function check(
  lines: readonly string[],
  expired = ledger,
  { language = "en", required = [] as string[] } = {},
) {
  const { artifact, findings } = withExpiredCertificationsChecked(
    draft([role, ["certifications", ...lines]], language),
    [expired],
    required,
  );
  // Whatever was taken out, the draft stays one the rest of the run accepts.
  expect(draftArtifactSchema.safeParse(artifact).success).toBe(true);
  for (const { id, claimIds, text } of artifact.sections.flatMap(({ blocks }) => blocks)) {
    for (const claim of artifact.claims.filter(({ blockId }) => blockId === id)) {
      expect(claimIds).toContain(claim.id);
      expect(text).toContain(claim.text);
    }
  }
  return { lines: texts(artifact).slice(1), codes: findings.map(({ code }) => code), artifact };
}

describe("expired certifications in a draft (#4231)", () => {
  const valid = "Harbour Data Engineer, Example Cloud (July 2025)";

  it("takes out its line and leaves the valid ones", () => {
    const result = check(["Ledger Administrator – Example Foundation, May 2019", valid]);
    expect(result.lines).toEqual([valid]);
    expect(result.codes).toEqual([expiredCertificationLeftOutCode]);
    expect(check([`Certified Ledger Administrator (2019) • ${valid}`]).lines).toEqual([valid]);
    expect(
      check(["Ledger Administrator, certification obtenue en mai 2019", valid], ledger, {
        language: "fr",
      }).lines,
    ).toEqual([valid]);
  });

  it("drops the section it empties, unless the application asks for that section", () => {
    const line = "Certified Ledger Administrator";
    expect(check([line]).artifact.sections).toHaveLength(1);
    const asked = check([line], ledger, { required: ["Certifications"] });
    expect(asked.lines).toEqual([`${line} (expired May 2022)`]);
    expect(asked.codes).toEqual([]);
  });

  it("says when it expired where the person keeps it, once", () => {
    const line = "Certified Ledger Administrator, Example Foundation (2019)";
    const dated = "Certified Ledger Administrator (expired May 2022), Example Foundation (2019)";
    expect(check([line], kept)).toMatchObject({ lines: [dated], codes: [] });
    expect(check([dated], kept).lines).toEqual([dated]);
    const until = "Certified Ledger Administrator (2019, valid until May 2022)";
    expect(check([until], kept).lines).toEqual([until]);
    expect(check(["Ledger Administrator"], kept, { language: "fr" }).lines).toEqual([
      "Ledger Administrator (expirée en mai 2022)",
    ]);
  });

  it("dates it in a line it shares with others by commas", () => {
    expect(check(["Ledger Administrator, Harbour Data Engineer, Tide Architect"]).lines).toEqual([
      "Ledger Administrator (expired May 2022), Harbour Data Engineer, Tide Architect",
    ]);
  });

  it("leaves a similar certification and everything else alone", () => {
    const lines = ["Certified Ledger Administrator Associate", valid];
    const result = check(lines);
    expect(result.lines).toEqual(lines);
    expect(result.codes).toEqual([]);
  });

  it("only warns about a sentence, and only while it does not say so", () => {
    const sentence = "Certified Ledger Administrator with ten years in ports.";
    const summary = (text: string, expired = ledger) =>
      withExpiredCertificationsChecked(draft([["summary", text]]), [expired]);
    const { artifact, findings } = summary(sentence);
    expect(texts(artifact)).toEqual([sentence]);
    expect(findings.map(({ code }) => code)).toEqual([expiredCertificationNamedCode]);
    expect(summary("Certified Ledger Administrator until it expired in 2022.").findings).toEqual(
      [],
    );
    expect(summary("Runs Kubernetes.", { ...ledger, name: "Kubernetes" }).findings).toEqual([]);
  });

  it("writes the date as exactly as the file gave it", () => {
    expect(expiredLabel("2022", "en")).toBe("expired in 2022");
    expect(expiredLabel("2022-05-31", "de")).toBe("abgelaufen im Mai 2022");
    expect(expiredLabel("2022-05", "pt")).toBe("expired May 2022");
  });

  it("reads only what has expired and what the profile does not date otherwise", async () => {
    const entry = (name: string, extra: object) => ({
      id: "certification-0123456789abcdef",
      kind: "certification",
      name,
      origin: "badge",
      importedAt: "2026-05-02T10:00:00Z",
      held: "added",
      factIds: [],
      ...extra,
    });
    const settings = {
      read: async () =>
        JSON.stringify({
          schemaVersion: 1,
          certifications: [
            entry("Old", { expiresOn: "2026-04" }),
            entry("Kept", { expiresOn: "2025", keepExpired: true }),
            entry("Ends this month", { expiresOn: "2026-05" }),
            entry("Without an end", {}),
            entry("Renewed", { expiresOn: "2024", held: "listed", disagrees: true }),
          ],
        }),
    };
    const now = new Date("2026-05-31T10:00:00Z");
    const expired = await readExpiredCertifications("/w", settings, now);
    expect(expired.map(({ name, keep }) => [name, keep])).toEqual([
      ["Old", false],
      ["Kept", true],
    ]);
    expect(await readExpiredCertifications("/w", { read: async () => undefined }, now)).toEqual([]);
  });

  it("checks what an author returns and keeps the author's own findings", async () => {
    const own = { code: "own", category: "evidence", severity: "warning", message: "Own." };
    const author = {
      execute: async () => ({
        output: draft([role, ["certifications", "Ledger Administrator"]]),
        outputFindings: [own],
      }),
    } as unknown as AuthorAgent;
    const run = (expired: readonly ExpiredCertification[]) =>
      withExpiredCertificationCheck(author, async () => expired, []).execute({} as never);
    const execution = await run([ledger]);
    expect(texts(execution.output)).toEqual([role[1]]);
    expect(execution.outputFindings?.map(({ code }) => code)).toEqual([
      "own",
      expiredCertificationLeftOutCode,
    ]);
    expect(texts((await run([])).output)).toHaveLength(2);
    expect(withExpiredCertificationCheck(author, undefined, [])).toBe(author);
  });
});
