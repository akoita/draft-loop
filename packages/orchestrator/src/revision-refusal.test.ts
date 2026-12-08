import { describe, expect, it } from "vitest";

import { revisionRefusal, revisionRefusalText } from "./revision-refusal.js";

const now = "2026-12-08T12:00:00.000Z";

function snapshot(
  overrides: {
    round?: number;
    maxRounds?: number;
    maxCostUsd?: number;
    totalCostUsd?: number;
    activeDurationMs?: number;
    maxDurationMs?: number;
    criticRounds?: number[];
  } = {},
) {
  return {
    runId: "run-1",
    round: overrides.round ?? 1,
    budget: {
      maxRounds: overrides.maxRounds ?? 3,
      ...(overrides.maxCostUsd === undefined ? {} : { maxCostUsd: overrides.maxCostUsd }),
      ...(overrides.maxDurationMs === undefined ? {} : { maxDurationMs: overrides.maxDurationMs }),
    },
    totalCostUsd: overrides.totalCostUsd ?? 0,
    executionHistory: (overrides.criticRounds ?? []).map((round) => ({
      runId: "run-1",
      round,
      step: "critic",
      status: "completed",
    })),
    durationAccounting: { activeDurationMs: overrides.activeDurationMs ?? 0, activeSince: null },
    startedAt: "2026-12-08T08:00:00.000Z",
  } as unknown as Parameters<typeof revisionRefusal>[0];
}

describe("revision refusal (#3699)", () => {
  it("allows a revision while rounds, cost and time remain", () => {
    expect(
      revisionRefusal(snapshot({ maxCostUsd: 3, totalCostUsd: 1, maxDurationMs: 1_800_000 }), now),
    ).toBeNull();
  });

  it("names the used-up time limit", () => {
    const run = snapshot({ maxDurationMs: 1_800_000, activeDurationMs: 1_800_000 });
    expect(revisionRefusal(run, now)).toBe("time");
  });

  it("refuses a revision the time left cannot fit, by the run's own rounds", () => {
    const tight = snapshot({
      maxDurationMs: 1_800_000,
      activeDurationMs: 1_200_000,
      criticRounds: [1],
    });
    expect(revisionRefusal(tight, now)).toBe("time");
    const roomy = snapshot({
      maxDurationMs: 1_800_000,
      activeDurationMs: 600_000,
      criticRounds: [1],
    });
    expect(revisionRefusal(roomy, now)).toBeNull();
  });

  it("names the spent cost budget", () => {
    expect(revisionRefusal(snapshot({ maxCostUsd: 3, totalCostUsd: 3 }), now)).toBe("cost");
  });

  it("names the last round before any budget", () => {
    const run = snapshot({ round: 3, maxRounds: 3, maxDurationMs: 1, activeDurationMs: 5 });
    expect(revisionRefusal(run, now)).toBe("rounds");
  });

  it("says in plain words what the person can still do", () => {
    expect(revisionRefusalText("time")).toBe(
      "Cannot request revision: this review used up its time limit. Keep the flagged points as they are and approve, or start a new review.",
    );
  });
});
