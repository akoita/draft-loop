import { describe, expect, it } from "vitest";
import type { ReviewFinding } from "./model.js";
import {
  type ReviewEndBoxInputs,
  reviewEndBox,
  reviewEndBoxListsGaps,
  reviewEndBoxText,
  reviewEndCostLabel,
  reviewEndGapsHeading,
} from "./review-end-box.js";

function finding(
  id: string,
  code: string,
  severity: ReviewFinding["severity"],
  decision: ReviewFinding["decision"] = "pending",
): ReviewFinding {
  return {
    id,
    code,
    category: code === "uncovered-requirement" ? "coverage" : "factuality",
    severity,
    message: id,
    decision,
    agreement: "critic-only",
  };
}

const gapA = finding("gap-a", "uncovered-requirement", "error");
const gapB = finding("gap-b", "uncovered-requirement", "error");
const suggestion = finding("wording", "duplicate-content", "warning");
const claim = finding("claim", "unsupported-claim", "error");
const wordMatchBlocker = {
  applicationReady: false,
  blockers: [{ code: "deterministic-error" as const, check: "uncovered-requirement" as const }],
};

function must<Value>(value: Value | null): Value {
  if (value === null) throw new Error("The box is missing.");
  return value;
}

function inputs(overrides: Partial<ReviewEndBoxInputs> = {}): ReviewEndBoxInputs {
  return {
    simplePath: true,
    state: "awaiting-approval",
    hasArtifact: true,
    reviewComplete: true,
    working: false,
    approved: false,
    findings: [gapA, gapB, suggestion],
    readiness: wordMatchBlocker,
    ...overrides,
  };
}

describe("the end-of-review box on the simple path (#3637)", () => {
  it("says the CV is ready when only confirmed gaps block, and settles them on Approve", () => {
    const box = reviewEndBox(inputs());
    expect(box).toEqual({
      kind: "ready",
      gaps: [
        { id: "gap-a", requirement: "gap-a" },
        { id: "gap-b", requirement: "gap-b" },
      ],
      pendingGapIds: ["gap-a", "gap-b"],
      suggestions: 1,
    });
    expect(reviewEndGapsHeading(must(box))).toBe("2 to prepare for");
    expect(reviewEndBoxListsGaps(box)).toBe(true);
    const text = reviewEndBoxText(must(box), true);
    expect(text.title).toBe("Your CV is ready to send");
    expect(text.action).toBe("Approve and download PDF");
    expect(text.detail).toContain("2 requirements of the job have no evidence");
    expect(text.effect).toBe(
      "Approving keeps these requirements in the run history as known gaps.",
    );
  });

  it("stays ready once the gaps are settled, with nothing left to settle", () => {
    const settled = [finding("gap-a", "uncovered-requirement", "error", "overridden"), suggestion];
    const box = reviewEndBox(inputs({ findings: settled }));
    expect(box).toMatchObject({ kind: "ready", pendingGapIds: [] });
    expect(reviewEndBoxText(must(box), false)).toMatchObject({
      action: "Approve",
      effect: "1 optional suggestion stays under Findings.",
    });
  });

  it("is ready when nothing blocks at all", () => {
    const box = reviewEndBox(inputs({ findings: [], readiness: null }));
    expect(box).toEqual({ kind: "ready", gaps: [], pendingGapIds: [], suggestions: 0 });
    expect(reviewEndBoxListsGaps(box)).toBe(false);
    expect(reviewEndBoxText(must(box), true).effect).toBeNull();
  });

  it("asks the person about a claim to check before anything else", () => {
    const box = reviewEndBox(inputs({ findings: [gapA, claim] }));
    expect(box).toMatchObject({ kind: "points", count: 1, gaps: [{ id: "gap-a" }] });
    expect(reviewEndBoxText(must(box), true).title).toBe("1 point needs your OK");
  });

  it("says a run past its limits keeps the points or starts a new review (#3699)", () => {
    const box = reviewEndBox(inputs({ findings: [claim], revisionClosed: true }));
    expect(box).toMatchObject({ kind: "points", count: 1, noRevision: true });
    expect(reviewEndBoxText(must(box), true).detail).toContain("can't revise any more");
  });

  it("names the requirement a gap is about when the host resolved it", () => {
    const named = {
      ...gapA,
      requirement: { id: "r1", text: "Hands-on LLM work" },
    } as ReviewFinding;
    const box = reviewEndBox(inputs({ findings: [named] }));
    expect(box).toMatchObject({ gaps: [{ id: "gap-a", requirement: "Hands-on LLM work" }] });
  });

  it("asks for a reason when a final check other than the word match fails", () => {
    const readiness = {
      applicationReady: false,
      blockers: [{ code: "disputed-dimension" as const }],
    };
    expect(reviewEndBox(inputs({ readiness }))).toEqual({ kind: "checks" });
  });

  it("asks for a reason when the word match fails with no confirmed gap to explain it", () => {
    expect(reviewEndBox(inputs({ findings: [suggestion] }))).toEqual({ kind: "checks" });
  });

  it("says a review the person stopped has ended, with no action", () => {
    const box = reviewEndBox(inputs({ state: "stopped" }));
    expect(box).toEqual({
      kind: "ended",
      reason: "stopped",
      main: "new-review",
      checkedVersion: null,
    });
    expect(reviewEndBoxText(must(box), true).action).toBeNull();
  });

  it("offers to open a run left in budget-exhausted for approval (#3639)", () => {
    const box = reviewEndBox(inputs({ state: "budget-exhausted" }));
    expect(box).toMatchObject({ kind: "ended", reason: "budget", main: "open-for-approval" });
    expect(reviewEndBoxText(must(box), true)).toMatchObject({
      title: "This review used its budget",
      action: "Open it for approval",
    });
  });

  it("brings back the checked version of a stopped review (#3686)", () => {
    const box = reviewEndBox(
      inputs({
        state: "stopped",
        ending: { kind: "stopped", main: { action: "return-to-checked", cost: "free" } },
        checkedVersion: 2,
      }),
    );
    expect(box).toMatchObject({ reason: "stopped", main: "return-to-checked", checkedVersion: 2 });
    expect(reviewEndBoxText(must(box), true)).toMatchObject({
      title: "You stopped this review",
      action: "Bring back version 2",
    });
  });

  it("shows an unchecked newest version even though its critique never finished (#3678)", () => {
    const box = reviewEndBox(
      inputs({
        reviewComplete: false,
        ending: { kind: "unchecked", main: { action: "return-to-checked", cost: "free" } },
        checkedVersion: 1,
      }),
    );
    expect(reviewEndBoxText(must(box), true)).toMatchObject({
      title: "The newest version was never checked",
      action: "Bring back version 1",
    });
  });

  it("offers only a new review when a failed run has nothing checked", () => {
    const box = reviewEndBox(
      inputs({
        state: "provider-error",
        ending: { kind: "provider-unrecoverable", main: { action: "new-review", cost: "paid" } },
      }),
    );
    expect(box).toMatchObject({ reason: "failed", main: "new-review" });
    expect(reviewEndBoxText(must(box), true).action).toBeNull();
    expect(reviewEndCostLabel("paid")).toBe("Paid");
  });

  it("shows nothing in Show everything, while the review works, or once approved", () => {
    expect(reviewEndBox(inputs({ simplePath: false }))).toBeNull();
    expect(reviewEndBox(inputs({ working: true }))).toBeNull();
    expect(reviewEndBox(inputs({ approved: true }))).toBeNull();
    expect(reviewEndBox(inputs({ reviewComplete: false }))).toBeNull();
    expect(reviewEndBox(inputs({ hasArtifact: false }))).toBeNull();
    expect(reviewEndBox(inputs({ state: "paused" }))).toBeNull();
  });
});

describe("the set-aside choice (#3687)", () => {
  it("reads the host's mark through the ending", async () => {
    const { reviewRunEnding } = await import("./review-run-ending.js");
    const { createFixtureReviewState } = await import("./model.js");
    const state = { ...createFixtureReviewState(), state: "stopped" as const, setAside: true };
    expect(reviewRunEnding(state).main).toEqual({ action: "show-choices", cost: "free" });
  });
});
