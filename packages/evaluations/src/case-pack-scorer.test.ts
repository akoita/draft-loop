import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { parseCasePack, scoreCasePackDraft } from "./case-pack-scorer.js";

const pack = parseCasePack(
  JSON.parse(
    readFileSync(
      new URL("../fixtures/case-packs/fictional-platform-engineer.json", import.meta.url),
      "utf8",
    ),
  ),
);

const draft = `# Fictional Candidate

## Experience

**Platform engineer | Globex Labs | Jan 2018 – Feb 2021**

- Cut payments ledger latency by 40% with a TypeScript service.
- migrated the reporting store to Postgres.

**Senior engineer | Northwind Freight | Mar 2021 – Present**

- Led a team of 6 engineers running Kubernetes clusters.
`;

describe("case pack scorer", () => {
  it("counts what the draft states, without its text", () => {
    const score = scoreCasePackDraft({ pack, draftMarkdown: draft });
    expect(score).toEqual({
      caseId: "fictional-platform-engineer",
      evidenceVersion: "fictional-evidence-v1",
      accomplishments: { stated: 3, total: 4 },
      requirements: { met: 2, total: 2 },
      roles: { present: 2, total: 3, outOfOrder: 1 },
      bullets: { total: 3, openingMidSentence: 1 },
      blockingFindings: null,
      missed: { accomplishments: ["a4"], requirements: [], roles: ["role-3"] },
    });
  });

  it("accepts any one alternative and ignores case and accents", () => {
    const score = scoreCasePackDraft({
      pack,
      draftMarkdown: "Lédger LATENCY down 40 percent; led six engineers.",
    });
    expect(score.missed.accomplishments).toEqual(["a3", "a4"]);
  });

  it("does not match a phrase inside a longer word", () => {
    const score = scoreCasePackDraft({ pack, draftMarkdown: "Typescripts and k8sx." });
    expect(score.requirements.met).toBe(0);
  });

  it("counts an accomplishment only when one block of the body states it", () => {
    const split = `## Experience

- Improved the payments ledger.
- Saved 40% on hosting.

## Skills

Migrated, Postgres, on-call, runbook
`;
    expect(scoreCasePackDraft({ pack, draftMarkdown: split }).accomplishments.stated).toBe(0);
  });

  it("keeps a wrapped bullet's lines in one block", () => {
    const wrapped = "• Cut the payments ledger\n  latency by 40%.\n";
    expect(
      scoreCasePackDraft({ pack, draftMarkdown: wrapped }).missed.accomplishments,
    ).not.toContain("a1");
  });

  it("places a role at its dated line, not at an earlier mention", () => {
    const ordered = `Senior engineer, formerly at Globex Labs.

Northwind Freight | Mar 2021 – Present

Globex Labs | Jan 2018 – Feb 2021
`;
    expect(scoreCasePackDraft({ pack, draftMarkdown: ordered }).roles.outOfOrder).toBe(0);
  });

  it("counts blocking findings in the latest round of a findings report", () => {
    const score = scoreCasePackDraft({
      pack,
      draftMarkdown: draft,
      findingsReport: {
        rounds: [
          { number: 1, findings: 2 },
          { number: 2, findings: 2 },
        ],
        findings: [
          { round: 1, severity: "error" },
          { round: 1, severity: "error" },
          { round: 2, severity: "error" },
          { round: 2, severity: "warning" },
        ],
      },
    });
    expect(score.blockingFindings).toBe(1);
  });

  it.each([
    [{ ...JSON.parse("{}") }, "$.version"],
    [
      {
        version: 1,
        id: "x",
        evidenceVersion: "v",
        accomplishments: [],
        requirements: [],
        roles: [],
      },
      "$.accomplishments",
    ],
    [
      {
        version: 1,
        id: "x",
        evidenceVersion: "v",
        accomplishments: [{ id: "a", anyOf: [["x"]] }],
        requirements: [],
        roles: [{ id: "r", employer: "E", start: "2020-13", end: "present" }],
      },
      "$.roles[0].start",
    ],
  ])("rejects an invalid pack at %#", (value, path) => {
    expect(() => parseCasePack(value)).toThrow(path);
  });
});
