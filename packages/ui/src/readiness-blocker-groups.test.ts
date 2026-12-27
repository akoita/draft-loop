import { describe, expect, it } from "vitest";
import type { ApprovalReadinessBlocker } from "./approval-readiness.js";
import { findingProgressLine, NOT_CRITIQUED_PROGRESS } from "./finding-progress.js";
import { formatReadinessBlockers, groupReadinessBlockers } from "./readiness-blocker-groups.js";
import { compactReadinessBlockers } from "./review-footer.js";
import { sendVerdict } from "./send-verdict.js";

// The 0.6.2 walk: six word-match misses and the six report findings they raised.
const wordMatch: ApprovalReadinessBlocker = {
  code: "deterministic-error",
  check: "uncovered-requirement",
};
const reportFinding: ApprovalReadinessBlocker = { code: "report-error" };
const walkBlockers: readonly ApprovalReadinessBlocker[] = [
  ...Array.from({ length: 6 }, () => wordMatch),
  ...Array.from({ length: 6 }, () => reportFinding),
];

describe("grouped readiness blockers", () => {
  it("counts identical blockers once and names the check", () => {
    expect(groupReadinessBlockers(walkBlockers)).toEqual([
      { blocker: wordMatch, count: 6 },
      { blocker: reportFinding, count: 6 },
    ]);
    expect(formatReadinessBlockers(walkBlockers)).toEqual([
      "6 validation checks failed: requirement wording not found in the draft (word match)",
      "6 readiness report findings block readiness",
    ]);
    expect(compactReadinessBlockers(walkBlockers)).toEqual([
      "6 validation checks failed: requirement wording not found in the draft (word match)",
      "6 readiness report findings block readiness",
    ]);
    expect(
      sendVerdict({ blocking: [], warnings: [], readiness: readiness(walkBlockers) }).reasons,
    ).toHaveLength(2);
  });

  it("gives a disputed dimension with a failing score one reason (#4164)", () => {
    expect(
      formatReadinessBlockers([
        { code: "unmet-rubric-threshold", dimension: "accuracy", score: 0.65, threshold: 0.8 },
        { code: "disputed-dimension", dimension: "accuracy" },
        { code: "disputed-dimension", dimension: "evidence" },
      ]),
    ).toEqual(["Accuracy score 65%; 80% required", "A readiness dimension remains disputed"]);
  });

  it("keeps different checks and dimensions apart, and single blockers as before", () => {
    const blockers: ApprovalReadinessBlocker[] = [
      wordMatch,
      { code: "deterministic-error", check: "unsupported-claim" },
      { code: "report-error", dimension: "evidence" },
      { code: "report-error", dimension: "evidence" },
      { code: "deterministic-error" },
    ];
    expect(formatReadinessBlockers(blockers)).toEqual([
      "Validation check failed: requirement wording not found in the draft (word match)",
      "Validation check failed: claim without evidence",
      "2 readiness report findings on evidence block readiness",
      "A deterministic validation check blocks readiness",
    ]);
  });
});

describe("finding progress", () => {
  it("says the critique has not run instead of calling nothing resolved", () => {
    const none = { resolved: 0, total: 0, needsAction: 0, runInProgress: true };
    expect(findingProgressLine({ ...none, critiqued: false })).toBe(NOT_CRITIQUED_PROGRESS());
    expect(findingProgressLine({ ...none, critiqued: true })).toBe("Nothing to decide.");
    expect(
      findingProgressLine({
        resolved: 1,
        total: 3,
        needsAction: 2,
        runInProgress: false,
        critiqued: false,
      }),
    ).toBe("1 of 3 resolved · 2 need action");
  });
});

function readiness(blockers: readonly ApprovalReadinessBlocker[]) {
  return {
    artifactId: "artifact-1",
    artifactVersion: 2,
    applicationReady: false,
    blockers,
  };
}
