import type { RunBudget, RunSnapshot } from "./index.js";
import { runBudgetReason } from "./revision-refusal.js";

/**
 * The extra a host lets a run use, once, when its limit hits before the first draft (#4139). The
 * plan is saved by then, so going on costs less than starting again. Without an offer a run never
 * passes its limit.
 */
export interface DraftContinuationOffer {
  readonly costUsd: number;
  readonly durationMs: number;
  /** Takes the extra from whatever pays for it; false refuses it and the run ends. */
  readonly claim?: () => Promise<boolean>;
}

/** The extra a run was given, kept on its snapshot so it is never given twice. */
export interface DraftContinuation {
  readonly costUsd: number;
  readonly durationMs: number;
  readonly at: string;
}

/** Whole millionths, so taking the extra off again gives back the exact limit. */
const usd = (value: number): number => Math.round(value * 1_000_000) / 1_000_000;

/** The budget with the run's extra added; a limit the run does not have stays absent. */
export function withDraftContinuation(
  budget: RunBudget,
  extra: Pick<DraftContinuation, "costUsd" | "durationMs"> | null | undefined,
): RunBudget {
  if (extra === null || extra === undefined) return budget;
  return {
    ...budget,
    ...(budget.maxCostUsd === undefined
      ? {}
      : { maxCostUsd: usd(budget.maxCostUsd + extra.costUsd) }),
    ...(budget.maxDurationMs === undefined
      ? {}
      : { maxDurationMs: budget.maxDurationMs + extra.durationMs }),
  };
}

/** The run's budget without its extra: what its workspace set, which a ceiling is checked against. */
export function budgetBeforeContinuation(
  run: Pick<RunSnapshot, "budget" | "draftContinuation">,
): RunBudget {
  const extra = run.draftContinuation;
  return extra === null || extra === undefined
    ? run.budget
    : withDraftContinuation(run.budget, {
        costUsd: -extra.costUsd,
        durationMs: -extra.durationMs,
      });
}

/**
 * The run with its limit raised so it can go on to its first draft, or undefined when it must end:
 * it has a draft, it already used its extra, the extra would not lift the limit that stopped it,
 * or the host refused it.
 */
export async function continuedBeforeDraft(
  snapshot: RunSnapshot,
  offer: DraftContinuationOffer | undefined,
  now: string,
): Promise<RunSnapshot | undefined> {
  if (offer === undefined || snapshot.artifact !== null) return undefined;
  if (snapshot.draftContinuation !== null && snapshot.draftContinuation !== undefined) {
    return undefined;
  }
  const { costUsd, durationMs } = offer;
  const continued: RunSnapshot = {
    ...snapshot,
    budget: withDraftContinuation(snapshot.budget, { costUsd, durationMs }),
    draftContinuation: { costUsd, durationMs, at: now },
    updatedAt: now,
  };
  if (runBudgetReason(continued, now) !== undefined) return undefined;
  try {
    if (offer.claim !== undefined && !(await offer.claim())) return undefined;
  } catch {
    // An extra that could not be claimed is not spent: the run ends at the limit it had.
    return undefined;
  }
  return continued;
}
