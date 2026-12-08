import { describe, expect, it } from "vitest";

import { createFixtureReviewState, type ReviewScreenState } from "./model.js";
import { reviewRunEnding, reviewRunEndingFacts } from "./review-run-ending.js";

const fixture = createFixtureReviewState();
const settled = (overrides: Partial<ReviewScreenState>): ReviewScreenState => ({
  ...fixture,
  findings: fixture.findings.map((finding) => ({ ...finding, decision: "rejected" as const })),
  approvalReadiness: null,
  execution: { ...fixture.execution, status: "idle" },
  ...overrides,
});

describe("reviewRunEnding", () => {
  it("reads a checked, settled draft as ready to approve", () => {
    const ending = reviewRunEnding(settled({ state: "awaiting-approval", reviewComplete: true }));
    expect(ending.kind).toBe("ready");
    expect(ending.main).toEqual({ action: "approve", cost: "free" });
  });

  it("reads an unchecked newest version as its own ending (#3678)", () => {
    const ending = reviewRunEnding(settled({ state: "awaiting-approval", reviewComplete: false }));
    expect(ending.kind).toBe("unchecked");
    expect(ending.main?.action).toBe("new-review");
  });

  it("counts blocking points the person still has to decide", () => {
    const state = settled({ state: "awaiting-approval", reviewComplete: true });
    const [first, ...rest] = state.findings;
    if (first === undefined) throw new Error("The fixture has findings.");
    const facts = reviewRunEndingFacts({
      ...state,
      findings: [{ ...first, severity: "error", decision: "pending" }, ...rest],
    });
    expect(facts.pointsToDecide).toBeGreaterThan(0);
  });

  it("knows the round limit from the run's budget", () => {
    const state = settled({ state: "awaiting-approval", reviewComplete: true });
    const facts = reviewRunEndingFacts({
      ...state,
      round: state.providerTransmissionPreflight.budget.maxRounds,
    });
    expect(facts.roundsLeft).toBe(false);
  });

  it("keeps a set-aside stopped run's choices one tap away", () => {
    const ending = reviewRunEnding(settled({ state: "stopped" }), { setAside: true });
    expect(ending.main).toEqual({ action: "show-choices", cost: "free" });
  });
});
