/**
 * Where a CV run rests and what it offers the person (#3682): one main action, a few other choices
 * and the cost class of each. Every surface that says what to do with a run (the review screen's
 * What now box, Run details, the next-step line, the agent channel) reads this one function, so no
 * screen can leave a run without a way on.
 *
 * The rule it keeps: every ending the person has to act on offers either a way to an approvable CV
 * or a new review with its price shown first (`runEndingHasWayOn`).
 */

/** What a choice costs: nothing, budget this run already reserved, or new credits after a confirm. */
export const runEndingCosts = ["free", "run-budget", "paid"] as const;
export type RunEndingCost = (typeof runEndingCosts)[number];

export const runEndingActions = [
  /** Pause a running review. */
  "pause",
  /** Stop the review. */
  "stop",
  /** Resume a paused or interrupted review. */
  "resume",
  /** Try a failed step again. */
  "retry",
  /** Make the last checked version the run's draft again. */
  "return-to-checked",
  /** Open a run that stopped on its budget for approval. */
  "open-for-approval",
  /** Look at the points that need the person's OK. */
  "decide-points",
  /** Approve the draft. */
  "approve",
  /** Approve the draft with a reason, past a failing final check. */
  "approve-with-reason",
  /** Ask the author for another round. */
  "request-revision",
  /** Start a new review of the same application. */
  "new-review",
  /** Download the approved CV. */
  "download",
  /** Leave the run as it is. */
  "leave",
  /** Show the choices of a run the person set aside. */
  "show-choices",
] as const;
export type RunEndingAction = (typeof runEndingActions)[number];

/**
 * - `working`: a step runs; nothing to do yet.
 * - `retrying`: the host retries a failed step on its own.
 * - `interrupted`: the step in flight was cut off and nothing runs.
 * - `paused`: the person paused the review.
 * - `provider-waiting`: a step failed and waits for the person's retry or recovery.
 * - `provider-unrecoverable`: a step failed and nothing can resume this run.
 * - `ready`: the checked draft waits for approval and nothing in it needs the person's OK.
 * - `points`: the checked draft has blocking points the person keeps or changes first.
 * - `checks`: a final check still fails, so approval needs a reason.
 * - `unchecked`: the run waits for approval on a version no critique finished (#3678).
 * - `budget-stopped`: the run stopped on its budget before reaching approval (#3639).
 * - `stopped`: the person stopped the review.
 * - `approved`: approved and not downloaded yet.
 * - `exported`: approved and downloaded.
 */
export const runEndingKinds = [
  "working",
  "retrying",
  "interrupted",
  "paused",
  "provider-waiting",
  "provider-unrecoverable",
  "ready",
  "points",
  "checks",
  "unchecked",
  "budget-stopped",
  "stopped",
  "approved",
  "exported",
] as const;
export type RunEndingKind = (typeof runEndingKinds)[number];

export interface RunEndingChoice {
  readonly action: RunEndingAction;
  readonly cost: RunEndingCost;
}

export interface RunEnding {
  readonly kind: RunEndingKind;
  /** The one main action, or null while the run needs nothing from the person. */
  readonly main: RunEndingChoice | null;
  /** The other choices, most useful first. */
  readonly others: readonly RunEndingChoice[];
  /** True when the run moves on without the person (a step runs or retries on its own). */
  readonly movesOnItsOwn: boolean;
  /** True when the run used all its rounds, so no revision can be requested. */
  readonly roundLimit: boolean;
  /** True when the person chose to leave this run as it is. */
  readonly setAside: boolean;
}

/** Recovery actions a failed step can offer, as the engine names them. */
export type RunEndingProviderAction = "retry" | "return-to-review" | "stop";

/** The facts about one run that decide its ending; callers read them from the run they hold. */
export interface RunEndingFacts {
  /** The run's workflow state, including the engine's `provider-error`. */
  readonly state: string;
  /** Whether a step is running now or queued to run. */
  readonly running: boolean;
  /** Whether the step in flight was cut off without a new attempt queued. */
  readonly interrupted: boolean;
  /** Whether the run has a draft. */
  readonly hasDraft: boolean;
  /** Whether a critique finished on the run's current draft. */
  readonly currentVersionChecked: boolean;
  /**
   * Whether the run has a checked version it can go back to and approve (#3685): the current
   * one or an earlier one. Absent reads as false.
   */
  readonly checkedVersionAvailable?: boolean;
  /** For a failed step: whether the host retries it on its own, and what the person can do. */
  readonly providerFailure: {
    readonly automaticRetry: boolean;
    readonly actions: readonly RunEndingProviderAction[];
  } | null;
  /** Whether another revision round fits the run's round limit. */
  readonly roundsLeft: boolean;
  /**
   * Whether a spent cost or time limit refuses another revision although rounds remain (#3699).
   * Absent reads as false.
   */
  readonly revisionClosed?: boolean;
  /** Blocking findings still waiting for the person's decision. */
  readonly pointsToDecide: number;
  /** Whether a final check other than an explained word match fails. */
  readonly finalCheckFails: boolean;
  /** Whether the person chose to leave this run as it is. */
  readonly setAside: boolean;
}

const workingStates: ReadonlySet<string> = new Set([
  "collecting",
  "ingesting",
  "drafting",
  "reviewing",
  "revising",
]);

const free = (action: RunEndingAction): RunEndingChoice => ({ action, cost: "free" });
const runBudget = (action: RunEndingAction): RunEndingChoice => ({ action, cost: "run-budget" });
const NEW_REVIEW: RunEndingChoice = { action: "new-review", cost: "paid" };
const LEAVE = free("leave");

/**
 * An ending the run cannot move on from: with a checked version, bringing it back to approve for
 * free; without one, a new review.
 */
function endedChoices(facts: RunEndingFacts): [RunEndingChoice, RunEndingChoice[]] {
  return facts.checkedVersionAvailable === true
    ? [free("return-to-checked"), [NEW_REVIEW, LEAVE]]
    : [NEW_REVIEW, [LEAVE]];
}

/** Endings the person may set aside: the run waits on them and nothing runs. */
const settableAside: ReadonlySet<RunEndingKind> = new Set([
  "provider-unrecoverable",
  "unchecked",
  "budget-stopped",
  "stopped",
]);

function ending(
  kind: RunEndingKind,
  main: RunEndingChoice | null,
  others: readonly RunEndingChoice[],
  facts: RunEndingFacts,
  movesOnItsOwn = false,
): RunEnding {
  const setAside = facts.setAside && settableAside.has(kind);
  return {
    kind,
    main: setAside ? free("show-choices") : main,
    others: setAside ? [NEW_REVIEW] : others,
    movesOnItsOwn,
    roundLimit: facts.state === "awaiting-approval" && !facts.roundsLeft,
    setAside,
  };
}

/** The other choices at approval: another round while the run's limits allow one, and a new review. */
function approvalOthers(facts: RunEndingFacts): RunEndingChoice[] {
  return facts.roundsLeft && facts.revisionClosed !== true
    ? [runBudget("request-revision"), NEW_REVIEW]
    : [NEW_REVIEW];
}

/** Where this run rests and what it offers. */
export function runEnding(facts: RunEndingFacts): RunEnding {
  const { state } = facts;
  if (state === "approved") return ending("approved", free("download"), [NEW_REVIEW], facts);
  if (state === "exported") return ending("exported", free("download"), [NEW_REVIEW], facts);
  if (state === "provider-error" && facts.providerFailure?.automaticRetry === true) {
    return ending("retrying", null, [free("stop")], facts, true);
  }
  if (facts.running || workingStates.has(state)) {
    if (facts.interrupted && !facts.running) {
      return ending("interrupted", runBudget("resume"), [free("stop")], facts);
    }
    return ending("working", null, [free("pause"), free("stop")], facts, true);
  }
  if (state === "paused") return ending("paused", runBudget("resume"), [free("stop")], facts);
  if (state === "provider-error") {
    const actions = facts.providerFailure?.actions ?? [];
    const recovery: RunEndingChoice[] = [];
    if (actions.includes("retry")) recovery.push(runBudget("retry"));
    if (actions.includes("return-to-review") && facts.hasDraft) {
      recovery.push(free("return-to-checked"));
    }
    const [main, ...rest] = recovery;
    if (main !== undefined) return ending("provider-waiting", main, [...rest, free("stop")], facts);
    return ending("provider-unrecoverable", ...endedChoices(facts), facts);
  }
  if (state === "budget-exhausted") {
    return facts.hasDraft
      ? ending("budget-stopped", free("open-for-approval"), [NEW_REVIEW, LEAVE], facts)
      : ending("budget-stopped", NEW_REVIEW, [LEAVE], facts);
  }
  if (state === "stopped") return ending("stopped", ...endedChoices(facts), facts);
  if (state === "awaiting-approval") {
    if (!facts.hasDraft || !facts.currentVersionChecked) {
      return ending("unchecked", ...endedChoices(facts), facts);
    }
    if (facts.pointsToDecide > 0) {
      return ending("points", free("decide-points"), approvalOthers(facts), facts);
    }
    if (facts.finalCheckFails) {
      return ending("checks", free("approve-with-reason"), approvalOthers(facts), facts);
    }
    return ending("ready", free("approve"), approvalOthers(facts), facts);
  }
  // A state this version does not know: offer the one action that always works.
  return ending("stopped", NEW_REVIEW, [LEAVE], facts);
}

/** Actions that reach an approvable or approved CV without new credits. */
const reachesApproval: ReadonlySet<RunEndingAction> = new Set([
  "resume",
  "retry",
  "return-to-checked",
  "open-for-approval",
  "decide-points",
  "approve",
  "approve-with-reason",
  "request-revision",
  "download",
]);

/**
 * The no-dead-end rule: an ending that waits on the person offers a main action, and among its
 * choices either a way to an approvable CV or a new review whose price is shown first.
 */
export function runEndingHasWayOn(value: RunEnding): boolean {
  if (value.movesOnItsOwn) return true;
  if (value.main === null) return false;
  const choices = [value.main, ...value.others];
  return choices.some(
    (choice) => reachesApproval.has(choice.action) || choice.action === "new-review",
  );
}
