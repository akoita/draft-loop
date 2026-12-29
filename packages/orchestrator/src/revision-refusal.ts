import { inspectDurationAccounting } from "./duration-accounting.js";
import type { RunSnapshot } from "./index.js";
import { roundsUsed } from "./kept-version.js";
import { revisionBudgetReason, revisionTimeReason } from "./revision-budget.js";
import { hasUnpricedMeteredCall, meteredCalls } from "./unpriced-cost.js";

type LimitSnapshot = Pick<
  RunSnapshot,
  | "runId"
  | "round"
  | "passedOver"
  | "budget"
  | "totalCostUsd"
  | "executionHistory"
  | "durationAccounting"
  | "startedAt"
>;

/**
 * Why the run's limits stop further work, in the engine's words, or undefined while they allow it:
 * its rounds, its cost budget, a cost it cannot price, or its time limit.
 */
export function runBudgetReason(snapshot: LimitSnapshot, now: string): string | undefined {
  if (snapshot.round > snapshot.budget.maxRounds) return "maximum rounds exhausted";
  const { maxCostUsd, maxDurationMs } = snapshot.budget;
  if (maxCostUsd !== undefined && snapshot.totalCostUsd >= maxCostUsd)
    return "maximum cost budget exhausted";
  if (maxCostUsd !== undefined && hasUnpricedMeteredCall(meteredCalls(snapshot)))
    return "cost budget cannot be enforced: a call's cost could not be estimated";
  if (maxDurationMs !== undefined) {
    const accounting = inspectDurationAccounting(
      snapshot.durationAccounting,
      snapshot.startedAt,
      now,
    );
    if (!accounting.valid || accounting.activeDurationMs >= maxDurationMs)
      return "maximum duration budget exhausted";
  }
  return undefined;
}

/** Which of the run's limits leaves no room for another revision. */
export type RevisionRefusal = "rounds" | "cost" | "time";

/**
 * Which limit refuses another revision of a run waiting for approval (#3699), or null while one
 * fits: no round left, a cost budget that cannot pay a revision and its critique, or a used-up time
 * limit. The screens read it to offer the ways on that remain instead of a refused button.
 */
export function revisionRefusal(snapshot: LimitSnapshot, now: string): RevisionRefusal | null {
  if (roundsUsed(snapshot) >= snapshot.budget.maxRounds) return "rounds";
  const reason = runBudgetReason(snapshot, now);
  if (reason !== undefined) return refusalFor(reason);
  if (revisionBudgetReason(snapshot, now) !== undefined) return "cost";
  return revisionTimeReason(snapshot, now) === undefined ? null : "time";
}

/** The limit a `runBudgetReason` names. */
export function refusalFor(reason: string): RevisionRefusal {
  if (reason.startsWith("maximum duration")) return "time";
  return reason.startsWith("maximum rounds") ? "rounds" : "cost";
}

/** The refusal in plain words, with what the person can still do. */
export function revisionRefusalText(refusal: RevisionRefusal): string {
  const why =
    refusal === "time"
      ? "this review used up its time limit"
      : refusal === "cost"
        ? "this review's budget cannot pay for another revision and its check"
        : "this review used all its rounds";
  return `Cannot request revision: ${why}. Keep the flagged points as they are and approve, or start a new review.`;
}
