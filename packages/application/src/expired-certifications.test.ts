import { factUsageKey } from "@draft-loop/domain/fact-usage";
import type { AuthorAgent } from "@draft-loop/orchestrator";
import { type DraftArtifact, draftArtifactSchema } from "@draft-loop/schemas";
import type { WorkspaceSettingsPort } from "@draft-loop/storage";
import { describe, expect, it } from "vitest";

import {
  type ExpiredCertification,
  expiredCertificationMissingCode,
  expiredCertificationNamedCode,
  expiredLabel,
  readExpiredCertifications,
  withExpiredCertificationCheck,
  withExpiredCertificationsDated,
} from "./expired-certifications.js";

const ledger: ExpiredCertification = {
  name: "Certified Ledger Administrator",
  issuer: "Example Foundation",
  issuedOn: "2019-05",
  expiresOn: "2022-05",
  expected: true,
};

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
function check(lines: readonly string[], language = "en", expired = ledger) {
  const { artifact, findings } = withExpiredCertificationsDated(
    draft([role, ["certifications", ...lines]], language),
    [expired],
  );
  expect(draftArtifactSchema.safeParse(artifact).success).toBe(true);
  // Each line and its claim change together.
  expect(artifact.claims.map(({ text }) => text)).toEqual(texts(artifact));
  return { lines: texts(artifact).slice(1), codes: findings.map(({ code }) => code) };
}

describe("expired certifications in a draft (#4231)", () => {
  const valid = "Harbour Data Engineer, Example Cloud (July 2025)";

  it("keeps the line and says when it was issued and expired, once", () => {
    const dated =
      "Certified Ledger Administrator (issued May 2019, expired May 2022), Example Foundation";
    expect(check(["Certified Ledger Administrator, Example Foundation", valid])).toEqual({
      lines: [dated, valid],
      codes: [],
    });
    expect(check([dated]).lines).toEqual([dated]);
    expect(check(["Ledger Administrator"], "fr").lines).toEqual([
      "Ledger Administrator (obtenue en mai 2019, expirée en mai 2022)",
    ]);
  });

  it("adds only the date the line lacks", () => {
    expect(check(["Ledger Administrator (2019)"]).lines).toEqual([
      "Ledger Administrator (2019, expired May 2022)",
    ]);
    const range = "Ledger Administrator – Example Foundation, 2019 – 2022";
    expect(check([range]).lines).toEqual([range]);
    const sameYear = { ...ledger, issuedOn: "2022-01", expiresOn: "2022-12" };
    expect(check(["Ledger Administrator (2022)"], "en", sameYear).lines).toEqual([
      "Ledger Administrator (2022, expired December 2022)",
    ]);
  });

  it("does not leave a passed date reading as valid", () => {
    expect(check(["Ledger Administrator (issued May 2019, valid until May 2022)"]).lines).toEqual([
      "Ledger Administrator (issued May 2019, expired May 2022)",
    ]);
    expect(check(["Ledger Administrator, valable jusqu’en mai 2022"], "fr").lines).toEqual([
      "Ledger Administrator, expirée en mai 2022",
    ]);
  });

  it("dates the right one in a line of several", () => {
    expect(check(["Tide Architect, Ledger Administrator, Harbour Data Engineer"]).lines).toEqual([
      "Tide Architect, Ledger Administrator (issued May 2019, expired May 2022), Harbour Data Engineer",
    ]);
  });

  it("asks for one the draft does not mention, unless a CV should not", () => {
    expect(check([valid])).toEqual({ lines: [valid], codes: [expiredCertificationMissingCode] });
    expect(check([valid], "en", { ...ledger, expected: false }).codes).toEqual([]);
  });

  it("leaves a similar certification alone", () => {
    const lines = ["Certified Ledger Administrator Associate", valid];
    expect(check(lines).lines).toEqual(lines);
  });

  it("only warns about a sentence, and only while it does not say so", () => {
    const sentence = "Certified Ledger Administrator with ten years in ports.";
    const summary = (text: string, expired = ledger) =>
      withExpiredCertificationsDated(draft([["summary", text]]), [expired]);
    const { artifact, findings } = summary(sentence);
    expect(texts(artifact)).toEqual([sentence]);
    expect(findings.map(({ code }) => code)).toEqual([expiredCertificationNamedCode]);
    expect(summary("Certified Ledger Administrator until it expired in 2022.").findings).toEqual(
      [],
    );
    expect(summary("Runs Kubernetes.", { ...ledger, name: "Kubernetes" }).findings).toEqual([]);
  });

  it("writes the date as exactly as the file gave it", () => {
    expect(expiredLabel("2022", "en")).toBe("expired 2022");
    expect(expiredLabel("2022-05-31", "de")).toBe("abgelaufen im Mai 2022");
    expect(expiredLabel("2022-05", "pt")).toBe("expired May 2022");
  });

  it("reads what has expired, and which of them a CV should mention", async () => {
    const entry = (name: string, extra: object) => ({
      id: "certification-0123456789abcdef",
      kind: "certification",
      name,
      origin: "badge",
      importedAt: "2026-05-02T10:00:00Z",
      held: "added",
      factIds: [],
      expiresOn: "2025",
      ...extra,
    });
    const heldBack = factUsageKey({
      category: "certification",
      field: "certification",
      value: "Held back (valid until 2025)",
    });
    const stored: Record<string, object> = {
      "career-certifications.json": {
        schemaVersion: 1,
        certifications: [
          entry("Old", { expiresOn: "2026-04" }),
          entry("Ends this month", { expiresOn: "2026-05" }),
          entry("Without an end", { expiresOn: undefined }),
          entry("Renewed", { held: "listed", disagrees: true }),
          entry("Basics", { kind: "course" }),
          entry("Taken out", { takenOut: true }),
          entry("Held back", {}),
        ],
      },
      "fact-usage.json": { schemaVersion: 1, sections: {}, facts: { [heldBack]: "never-say" } },
    };
    const reading = (documents: Record<string, object>) =>
      ({
        read: async (_root: string, key: string) =>
          documents[key] === undefined ? undefined : JSON.stringify(documents[key]),
      }) as unknown as WorkspaceSettingsPort;
    const now = new Date("2026-05-31T10:00:00Z");
    const expired = await readExpiredCertifications("/w", reading(stored), now);
    expect(expired.map(({ name, expected }) => [name, expected])).toEqual([
      ["Old", true],
      ["Basics", false],
      ["Taken out", false],
      ["Held back", false],
    ]);
    expect(await readExpiredCertifications("/w", reading({}), now)).toEqual([]);
  });

  it("checks what an author returns and keeps the author's own findings", async () => {
    const own = { code: "own", category: "evidence", severity: "warning", message: "Own." };
    const author = {
      execute: async () => ({ output: draft([role]), outputFindings: [own] }),
    } as unknown as AuthorAgent;
    const run = (expired: readonly ExpiredCertification[]) =>
      withExpiredCertificationCheck(author, async () => expired).execute({} as never);
    expect((await run([ledger])).outputFindings?.map(({ code }) => code)).toEqual([
      "own",
      expiredCertificationMissingCode,
    ]);
    expect((await run([])).outputFindings).toEqual([own]);
    expect(withExpiredCertificationCheck(author, undefined)).toBe(author);
  });
});
