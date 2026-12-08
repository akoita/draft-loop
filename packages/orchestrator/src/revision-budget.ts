import { remainingCostUsd } from "./call-cost-budget.js";
import { inspectDurationAccounting } from "./duration-accounting.js";
import type { RunSnapshot } from "./index.js";

type BudgetSnapshot = Pick<RunSnapshot, "runId" | "budget" | "totalCostUsd" | "executionHistory">;

/**
 * The most this run spent on one round so far: the estimated cost of its completed calls, summed
 * per round. Undefined before any priced round, when the run itself predicts nothing.
 */
export function costliestRoundUsd(snapshot: BudgetSnapshot): number | undefined {
  const byRound = new Map<number, number>();
  for (const execution of snapshot.executionHistory) {
    if (execution.runId !== snapshot.runId || execution.status !== "completed") continue;
    if (execution.estimatedUsd === null) continue;
    byRound.set(execution.round, (byRound.get(execution.round) ?? 0) + execution.estimatedUsd);
  }
  const costs = [...byRound.values()].filter((cost) => cost > 0);
  return costs.length === 0 ? undefined : Math.max(...costs);
}

/**
 * Why a revision should not start (#3683): what the run may still spend does not cover a round
 * like its costliest one, a revision and its critique. Starting anyway would leave a version no
 * critique can check, which the person can neither approve nor revise. Undefined when the run has
 * no cost limit or no priced round to go by.
 */
export function revisionBudgetReason(snapshot: BudgetSnapshot): string | undefined {
  const remaining = remainingCostUsd(snapshot);
  const round = costliestRoundUsd(snapshot);
  if (remaining === undefined || round === undefined || remaining >= round) return undefined;
  return `maximum cost budget: a revision and its critique could cost about $${round.toFixed(2)} and $${Math.max(0, remaining).toFixed(2)} remains`;
}

type TimeSnapshot = Pick<
  RunSnapshot,
  "runId" | "budget" | "executionHistory" | "durationAccounting" | "startedAt"
>;

/**
 * Why a revision should not start for lack of time (#3699): the run's time limit leaves less than
 * one round takes on average, counted in active time only (waits for the person do not count).
 * Starting anyway would stop the run before the critic checks the new version. Undefined when the
 * run has no time limit or no finished round to go by.
 */
export function revisionTimeReason(snapshot: TimeSnapshot, now: string): string | undefined {
  const limit = snapshot.budget.maxDurationMs;
  if (limit === undefined) return undefined;
  const rounds = new Set(
    snapshot.executionHistory
      .filter(
        (execution) =>
          execution.runId === snapshot.runId &&
          execution.step === "critic" &&
          execution.status === "completed",
      )
      .map((execution) => execution.round),
  ).size;
  if (rounds === 0) return undefined;
  const accounting = inspectDurationAccounting(
    snapshot.durationAccounting,
    snapshot.startedAt,
    now,
  );
  if (!accounting.valid) return undefined;
  const perRound = accounting.activeDurationMs / rounds;
  const remaining = limit - accounting.activeDurationMs;
  if (remaining >= perRound) return undefined;
  const minutes = (ms: number) => Math.max(0, Math.round(ms / 60_000));
  return `maximum duration budget: a revision and its critique take about ${minutes(perRound)} min and ${minutes(remaining)} min remain`;
}
