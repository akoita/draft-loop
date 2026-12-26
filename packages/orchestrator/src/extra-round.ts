import { remainingCostUsd } from "./call-cost-budget.js";
import { withDraftContinuation } from "./draft-continuation.js";
import { inspectDurationAccounting } from "./duration-accounting.js";
import type { RunBudget, RunSnapshot } from "./index.js";
import { roundsUsed } from "./kept-version.js";
import { costliestRoundUsd } from "./revision-budget.js";
import { revisionRefusal } from "./revision-refusal.js";

/**
 * One more round for a review whose limits leave no room for it (#3649). The person pays for it on
 * a hosted service, so the run keeps which reservation paid and what it had spent before.
 */
export interface ExtraRound {
  readonly reservationId: string;
  /** The round it pays for. */
  readonly round: number;
  /** What it added to the run's cost and time limits; the round limit rises by one. */
  readonly costUsd: number;
  readonly durationMs: number;
  /** The run's cost when it was bought, so the round's own cost can be told. */
  readonly spentBeforeUsd: number;
  readonly at: string;
}

/** What one more round needs from the run's limits. */
export interface ExtraRoundOffer {
  readonly round: number;
  readonly costUsd: number;
  readonly durationMs: number;
  /** The most the round may cost: what the run has left and what is added. */
  readonly spendUsd: number;
}

/** The most one round may cost. A review whose rounds cost more is not offered another. */
export const maximumExtraRoundUsd = 3;
/** A revision may cost a little more than the costliest round so far. */
const roundMargin = 1.25;
/** Room for a revision and its critique, however fast the earlier rounds were. */
const minimumRoundMs = 30 * 60 * 1000;

const usd = (value: number): number => Math.round(value * 1_000_000) / 1_000_000;

type OfferSnapshot = Pick<
  RunSnapshot,
  | "runId"
  | "state"
  | "round"
  | "artifact"
  | "budget"
  | "totalCostUsd"
  | "executionHistory"
  | "durationAccounting"
  | "startedAt"
  | "passedOver"
>;

/** The budget one more round needs. */
function raised(budget: RunBudget, extra: Pick<ExtraRound, "costUsd" | "durationMs">): RunBudget {
  return {
    ...withDraftContinuation(budget, extra),
    maxRounds: budget.maxRounds + 1,
  };
}

/** The budget with everything a run was given on top of its workspace's limits. */
export function withRunExtras(
  budget: RunBudget,
  run: Pick<RunSnapshot, "draftContinuation" | "extraRounds">,
): RunBudget {
  return (run.extraRounds ?? []).reduce(
    raised,
    withDraftContinuation(budget, run.draftContinuation),
  );
}

/** What the run's workspace set, without its extras: the budget a ceiling is checked against. */
export function budgetBeforeExtras(
  run: Pick<RunSnapshot, "budget" | "draftContinuation" | "extraRounds">,
): RunBudget {
  const extras = run.extraRounds ?? [];
  const added = [...extras, ...(run.draftContinuation == null ? [] : [run.draftContinuation])];
  const total = (field: "costUsd" | "durationMs") =>
    added.reduce((sum, extra) => sum + extra[field], 0);
  return {
    ...withDraftContinuation(run.budget, {
      costUsd: -total("costUsd"),
      durationMs: -total("durationMs"),
    }),
    maxRounds: run.budget.maxRounds - extras.length,
  };
}

/**
 * What one more round would add to the run's limits, or null when it is not on offer: a revision
 * still fits, the run is not waiting for approval, or more room would not lift what refuses it.
 */
export function extraRoundOffer(run: OfferSnapshot, now: string): ExtraRoundOffer | null {
  if (run.state !== "awaiting-approval" || run.artifact === null) return null;
  if (revisionRefusal(run, now) === null) return null;
  const roundUsd = (costliestRoundUsd(run) ?? 0) * roundMargin;
  if (roundUsd > maximumExtraRoundUsd) return null;
  const left = Math.max(0, remainingCostUsd(run) ?? 0);
  // A run can end past its limit, so the extra also covers what it overspent.
  const overspent = Math.max(0, -(remainingCostUsd(run) ?? 0));
  const costUsd = usd(Math.max(0, roundUsd - left) + overspent);

  const accounting = inspectDurationAccounting(run.durationAccounting, run.startedAt, now);
  if (!accounting.valid) return null;
  const rounds = Math.max(1, roundsUsed(run));
  const roundMs = Math.max(minimumRoundMs, accounting.activeDurationMs / rounds);
  const leftMs =
    (run.budget.maxDurationMs ?? Number.POSITIVE_INFINITY) - accounting.activeDurationMs;
  const durationMs = Math.ceil(Math.max(0, roundMs - leftMs));

  const lifted = { ...run, budget: raised(run.budget, { costUsd, durationMs }) };
  if (revisionRefusal(lifted, now) !== null) return null;
  return {
    round: roundsUsed(run) + 1,
    costUsd,
    durationMs,
    spendUsd: usd(left + costUsd - overspent),
  };
}

/** The run with one more round added, or undefined when none is on offer. */
export function withExtraRound(
  run: RunSnapshot,
  reservationId: string,
  now: string,
): RunSnapshot | undefined {
  const offer = extraRoundOffer(run, now);
  if (offer === null) return undefined;
  const { round, costUsd, durationMs } = offer;
  const extra: ExtraRound = {
    reservationId,
    round,
    costUsd,
    durationMs,
    spentBeforeUsd: run.totalCostUsd,
    at: now,
  };
  return {
    ...run,
    budget: raised(run.budget, extra),
    extraRounds: [...(run.extraRounds ?? []), extra],
  };
}

const separator = "#round-";

/** A reservation id for one more round of a run; the run id reads back from it. */
export function extraRoundReservationId(runId: string, unique: string): string {
  return `${runId}${separator}${unique}`;
}

/** The run a credit reservation is for: its own id, or the run whose extra round it pays. */
export function reservedRunId(reservationId: string): string {
  const at = reservationId.indexOf(separator);
  return at === -1 ? reservationId : reservationId.slice(0, at);
}
