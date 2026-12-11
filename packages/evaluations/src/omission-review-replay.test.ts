import { describe, expect, it } from "vitest";

import {
  compareOmissionReviewPaths,
  incrementalEvidence,
  type ReplayEvidence,
  type ReplayRound,
  type ReplayVerdict,
} from "./omission-review-replay.js";

// Frozen fictional drafts and recorded synthetic verdicts (#3789).
const evidence: readonly ReplayEvidence[] = [
  { id: "e-billing", characters: 400, inPlan: true },
  { id: "e-onboarding", characters: 300, inPlan: true },
  { id: "e-uptime", characters: 350, inPlan: true, priorityRequirementId: "r-reliability" },
  { id: "e-warehouse", characters: 500, inPlan: false },
  { id: "e-mentoring", characters: 250, inPlan: false },
  { id: "e-audit", characters: 450, inPlan: true },
];
const unchanged: ReplayRound = {
  draftCharacters: 6_000,
  themeCharacters: 1_000,
  before: { c1: ["e-billing"], c2: ["e-onboarding"] },
  after: { c1: ["e-billing"], c2: ["e-onboarding"] },
  priorOmissions: [],
  uncoveredPriorities: [],
  changed: [],
};
const options = { sliceSize: 2, offPlanSample: 1 };
const none: readonly ReplayVerdict[] = [];

describe("incremental omission review replay (#3789)", () => {
  it("sends far less for an unchanged draft and marks every figure simulated", () => {
    const result = compareOmissionReviewPaths(unchanged, evidence, none, options);
    expect(result.simulated).toBe(true);
    expect(result.full.calls).toBe(3);
    expect(result.incremental.calls).toBe(1);
    expect(result.incremental.simulatedInputCharacters).toBeLessThan(
      result.full.simulatedInputCharacters,
    );
  });

  it("reads deleted proof, changed claims, prior omissions and uncovered priorities", () => {
    const round: ReplayRound = {
      ...unchanged,
      after: { c1: ["e-billing", "e-audit"] },
      priorOmissions: ["e-warehouse"],
      uncoveredPriorities: ["r-reliability"],
    };
    expect(incrementalEvidence(round, evidence, 1)).toEqual([
      "e-audit",
      "e-billing",
      "e-mentoring",
      "e-onboarding",
      "e-uptime",
      "e-warehouse",
    ]);
  });

  it("counts actionable, missed material and duplicate findings for both paths", () => {
    const verdicts: readonly ReplayVerdict[] = [
      // Repeated from the last round and still omitted: a duplicate on both paths.
      { evidenceId: "e-warehouse", omitted: true, material: true },
      // Off-plan and never cited: the sample of one picks e-mentoring, so this is missed.
      { evidenceId: "e-uptime", omitted: true, material: true },
      { evidenceId: "e-audit", omitted: true, material: false },
    ];
    const round: ReplayRound = { ...unchanged, priorOmissions: ["e-warehouse"] };
    const result = compareOmissionReviewPaths(round, evidence, verdicts, options);
    expect(result.full).toMatchObject({
      actionableOmissions: 3,
      missedMaterial: [],
      duplicates: 1,
    });
    expect(result.incremental).toMatchObject({
      actionableOmissions: 1,
      missedMaterial: ["e-uptime"],
      duplicates: 1,
    });
  });

  it("falls back to the full pass when permissions, brief, plan, prompt or model change", () => {
    for (const change of ["permissions", "brief", "plan", "prompt", "model"] as const) {
      const result = compareOmissionReviewPaths(
        { ...unchanged, changed: [change, change] },
        evidence,
        none,
        options,
      );
      expect(result.incremental.fellBackBecause).toEqual([change]);
      expect(result.incremental.calls).toBe(result.full.calls);
    }
  });

  it("never reads an id the evidence does not hold, and repeats nothing", () => {
    const round: ReplayRound = {
      ...unchanged,
      after: { c1: ["e-billing", "e-billing", "e-gone"] },
      priorOmissions: ["e-gone", "e-gone"],
    };
    const ids = incrementalEvidence(round, evidence, 0);
    expect(ids).not.toContain("e-gone");
    expect(new Set(ids).size).toBe(ids.length);
  });
});
