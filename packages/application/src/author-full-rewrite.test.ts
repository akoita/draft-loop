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

  it("does not count a requirement only a gap of the plan holds (#4005)", () => {
    const coverage = [
      { requirementId: "r1", verdict: "covered" as const },
      { requirementId: "r2", verdict: "covered" as const },
      ...["r3", "r4", "r5"].map((requirementId) => ({
        requirementId,
        verdict: "uncovered" as const,
      })),
    ];
    const theme = (gap: boolean, requirementIds: string[]) => ({
      title: "Theme",
      rationale: "Why.",
      requirementIds,
      evidenceChunkIds: gap ? [] : ["c1"],
      gap,
    });
    const rewrites = (themes: ReturnType<typeof theme>[]) =>
      revisionNeedsFullRewrite({
        findings: [],
        requirementCoverage: coverage,
        applicationPlan: { themes },
        currentArtifact: draft(12),
      });
    expect(rewrites([])).toBe(true);
    expect(rewrites([theme(true, ["r4", "r5"])])).toBe(false);
    // Another theme has evidence for them, so a rewrite can cover them.
    expect(rewrites([theme(true, ["r4", "r5"]), theme(false, ["r4", "r5"])])).toBe(true);
  });

  it("rewrites when left-out accomplishments rival the draft's blocks", () => {
    const omitted = Array.from({ length: 3 }, () => error("coverage-omitted-accomplishment"));
    expect(revisionNeedsFullRewrite({ findings: omitted, currentArtifact: draft(5) })).toBe(true);
    expect(revisionNeedsFullRewrite({ findings: omitted, currentArtifact: draft(12) })).toBe(false);
  });
});
