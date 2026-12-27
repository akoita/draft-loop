import { describe, expect, it } from "vitest";

import { autopilotConflicts, autopilotDecision } from "./autopilot.js";

const none = { disputedClaims: 0, factualityErrors: 0 };

describe("autopilot decision", () => {
  it("continues through blocking findings and stalled scores below the round limit", () => {
    for (const stopReason of ["blocked-findings", "stable-convergence"] as const) {
      expect(autopilotDecision({ stopReason, round: 1, maxRounds: 3, conflicts: none })).toBe(
        "continue",
      );
    }
  });

  it("stops at the round limit and for other stop reasons", () => {
    expect(
      autopilotDecision({
        stopReason: "blocked-findings",
        round: 3,
        maxRounds: 3,
        conflicts: none,
      }),
    ).toBe("stop");
    expect(
      autopilotDecision({ stopReason: "max-rounds", round: 2, maxRounds: 3, conflicts: none }),
    ).toBe("stop");
  });

  it("revises once on a conflict, then pauses on a conflict that is still there", () => {
    const input = { stopReason: "blocked-findings", maxRounds: 3 } as const;
    for (const conflicts of [
      { disputedClaims: 1, factualityErrors: 0 },
      { disputedClaims: 0, factualityErrors: 1 },
    ]) {
      expect(autopilotDecision({ ...input, round: 1, conflicts })).toBe("continue");
      expect(autopilotDecision({ ...input, round: 2, conflicts })).toBe("pause-on-conflict");
    }
    expect(autopilotDecision({ ...input, round: 2, conflicts: none })).toBe("continue");
  });

  it("pauses on a persisting blocking finding, before the conflict reason", () => {
    const input = {
      stopReason: "blocked-findings",
      round: 1,
      maxRounds: 3,
      persistingFindings: 1,
    } as const;
    expect(autopilotDecision({ ...input, conflicts: none })).toBe("pause-on-persisting");
    expect(
      autopilotDecision({ ...input, conflicts: { disputedClaims: 1, factualityErrors: 0 } }),
    ).toBe("pause-on-persisting");
    expect(autopilotDecision({ ...input, round: 3, conflicts: none })).toBe("stop");
  });

  it("lets a writer and a critic with a verdict discuss until a round changes nothing", () => {
    const input = {
      stopReason: "blocked-findings",
      maxRounds: 5,
      persistingFindings: 1,
      conflicts: { disputedClaims: 1, factualityErrors: 1 },
    } as const;
    const decide = (round: number, unchanged: boolean) =>
      autopilotDecision({ ...input, round, agreement: { unchanged } });
    expect(decide(3, false)).toBe("continue");
    expect(decide(3, true)).toBe("pause-on-persisting");
    expect(decide(5, false)).toBe("stop");
  });

  it("counts disputed claims and blocking factuality findings only", () => {
    expect(
      autopilotConflicts({ claims: [{ status: "disputed" }, { status: "verified" }] as never }, [
        { severity: "error", category: "factuality" },
        { severity: "warning", category: "factuality" },
        { severity: "error", category: "coverage" },
        { severity: "error" },
      ]),
    ).toEqual({ disputedClaims: 1, factualityErrors: 1 });
    expect(autopilotConflicts(null, [])).toEqual(none);
  });
});
