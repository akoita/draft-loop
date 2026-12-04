import { describe, expect, it } from "vitest";

import { revisionNeedsFullRewrite } from "./author-full-rewrite.js";

function draft(blocks: number) {
  return {
    sections: [{ blocks: Array.from({ length: blocks }) }],
  } as unknown as Parameters<typeof revisionNeedsFullRewrite>[0]["currentArtifact"];
}

const error = (code: string) => ({ code, severity: "error" as const });

describe("revision rewrite choice", () => {
  it("patches a draft with a few ordinary findings", () => {
    expect(
      revisionNeedsFullRewrite({
        findings: [error("missing-metric"), error("coverage-omitted-accomplishment")],
        requirementCoverage: [
          { verdict: "covered" },
          { verdict: "covered" },
          { verdict: "uncovered" },
        ],
        currentArtifact: draft(12),
      }),
    ).toBe(false);
  });

  it("rewrites a thin draft or one missing a required section", () => {
    for (const code of ["thin-draft", "required-section-evidence-omitted"]) {
      expect(
        revisionNeedsFullRewrite({ findings: [error(code)], currentArtifact: draft(12) }),
      ).toBe(true);
    }
    expect(
      revisionNeedsFullRewrite({
        findings: [{ code: "thin-draft", severity: "warning" }],
        currentArtifact: draft(12),
      }),
    ).toBe(false);
  });

  it("rewrites when most judged requirements are uncovered", () => {
    const coverage = [
      { verdict: "covered" as const },
      ...Array.from({ length: 9 }, () => ({ verdict: "uncovered" as const })),
    ];
    expect(
      revisionNeedsFullRewrite({
        findings: [],
        requirementCoverage: coverage,
        currentArtifact: draft(4),
      }),
    ).toBe(true);
    expect(
      revisionNeedsFullRewrite({
        findings: [],
        requirementCoverage: [{ verdict: "uncovered" }, { verdict: "uncovered" }],
        currentArtifact: draft(4),
      }),
    ).toBe(false);
  });

  it("rewrites when left-out accomplishments rival the draft's blocks", () => {
    const omitted = Array.from({ length: 3 }, () => error("coverage-omitted-accomplishment"));
    expect(revisionNeedsFullRewrite({ findings: omitted, currentArtifact: draft(5) })).toBe(true);
    expect(revisionNeedsFullRewrite({ findings: omitted, currentArtifact: draft(12) })).toBe(false);
  });
});
