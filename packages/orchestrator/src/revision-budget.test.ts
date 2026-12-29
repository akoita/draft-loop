import { createWorkspace } from "@draft-loop/domain";
import { describe, expect, it, vi } from "vitest";

import {
  type Critique,
  createOrchestrationEngine,
  hasCompletedIndependentCritique,
  InMemoryRunStore,
} from "./index.js";
import { costliestRoundUsd, revisionBudgetReason, revisionRoundUsd } from "./revision-budget.js";
import { artifact, context, execution } from "./shared.test-support.js";

function harness() {
  const store = new InMemoryRunStore();
  const authorCalls = vi.fn(async () =>
    execution(artifact("2026-08-12T10:00:00.000Z"), "anthropic", "author-test"),
  );
  const engine = createOrchestrationEngine({
    author: { execute: authorCalls },
    critic: {
      execute: async () => execution<Critique>({ findings: [] }, "openai", "critic-test"),
    },
    store,
    contextResolver: async () => context,
    now: () => "2026-08-12T10:00:00.000Z",
  });
  return { engine, authorCalls };
}

const start = (maxCostUsd: number) => ({
  runId: "run-1",
  workspace: createWorkspace("workspace-1"),
  context,
  budget: { maxRounds: 3, maxCostUsd },
});

describe("a revision only when its critique fits the budget (#3683)", () => {
  const record = (round: number, step: string, estimatedUsd: number | null, status = "completed") =>
    ({ runId: "run-1", round, step, status, estimatedUsd }) as never;

  it("prices a revision as a rewrite, not as the first draft (#4295)", () => {
    const snapshot = {
      runId: "run-1",
      budget: { maxRounds: 3, maxCostUsd: 2.5 },
      totalCostUsd: 1.4,
      executionHistory: [record(1, "author", 1.2), record(1, "critic", 0.2)],
    };
    expect(costliestRoundUsd(snapshot)).toBeCloseTo(1.4, 9);
    expect(revisionRoundUsd(snapshot)).toBeCloseTo(1, 9);
    // $1.10 is left: less than the first round cost, and enough for a rewrite.
    expect(revisionBudgetReason(snapshot)).toBeUndefined();
    expect(revisionBudgetReason({ ...snapshot, totalCostUsd: 1.6 })).toContain(
      "could cost about $1.00 and $0.90 remains",
    );
    expect(
      revisionBudgetReason({ ...snapshot, budget: { maxRounds: 3 }, totalCostUsd: 99 }),
    ).toBeUndefined();
    expect(revisionBudgetReason({ ...snapshot, executionHistory: [] })).toBeUndefined();
  });

  it("prices a revision that reads the evidence from the cache lower than one that pays for it again", () => {
    const at = (step: string, estimatedUsd: number, completedAt: string) =>
      ({ runId: "run-1", round: 1, step, status: "completed", estimatedUsd, completedAt }) as never;
    // The Pigment test run of 2026-12-29: $1.695 left, and the correction was refused.
    const snapshot = {
      runId: "run-1",
      budget: { maxRounds: 2, maxCostUsd: 4 },
      totalCostUsd: 2.305,
      executionHistory: [
        at("author", 1.825, "2026-12-29T12:40:00.000Z"),
        at("critic", 0.48, "2026-12-29T12:41:37.000Z"),
      ],
    };
    expect(revisionRoundUsd(snapshot, "2026-12-29T12:41:40.000Z")).toBeCloseTo(1.088, 3);
    expect(revisionBudgetReason(snapshot, "2026-12-29T12:41:40.000Z")).toBeUndefined();
    expect(revisionRoundUsd(snapshot, "2026-12-29T12:50:00.000Z")).toBeCloseTo(1.697, 3);
    expect(revisionBudgetReason(snapshot, "2026-12-29T12:50:00.000Z")).toContain(
      "could cost about $1.70 and $1.69 remains",
    );
  });

  it("goes by a later round that cost more", () => {
    const executionHistory = [
      record(1, "author", 0.3),
      record(1, "critic", 0.1),
      record(2, "revision", 0.5),
      record(2, "critic", 0.1),
      record(2, "critic", 5, "failed"),
    ];
    const snapshot = { runId: "run-1", budget: { maxRounds: 3 }, totalCostUsd: 1 };
    expect(revisionRoundUsd({ ...snapshot, executionHistory })).toBeCloseTo(0.6, 9);
  });

  it("keeps the checked version at approval instead of a revision it cannot check", async () => {
    const { engine, authorCalls } = harness();
    const first = await engine.start(start(0.03));
    expect(first.state).toBe("awaiting-approval");
    expect(first.totalCostUsd).toBeCloseTo(0.02, 9);

    await engine.requestRevision("run-1");
    const kept = await engine.resume("run-1");

    expect(authorCalls).toHaveBeenCalledTimes(1);
    expect(kept.state).toBe("awaiting-approval");
    expect(kept.round).toBe(1);
    expect(kept.artifact?.version).toBe(1);
    expect(hasCompletedIndependentCritique(kept)).toBe(true);
    const events = await engine.events("run-1");
    expect(events.find((event) => event.type === "budget.exhausted")?.details).toMatchObject({
      kept: "checked-version",
    });
    expect((await engine.approve("run-1")).state).toBe("approved");
  });

  it("starts the revision when a revision and its critique still fit", async () => {
    const { engine, authorCalls } = harness();
    await engine.start(start(1));

    await engine.requestRevision("run-1");
    await engine.resume("run-1");

    expect(authorCalls).toHaveBeenCalledTimes(2);
  });
});
