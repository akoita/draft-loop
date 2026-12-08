import { t } from "@lingui/core/macro";
import type { ReviewScreenState } from "./model.js";

/** The next-action line above the draft: a short label and what it means for the person. */
export interface ReviewStatusLine {
  readonly label: string;
  readonly detail: string;
}

type RunStatusInput = Pick<
  ReviewScreenState,
  "state" | "execution" | "round" | "artifact" | "setup" | "reviewComplete"
> &
  Partial<Pick<ReviewScreenState, "providerFailure">>;

/**
 * Whether the author–critic loop is working right now. While it is, a missing critique is
 * expected, not a failure, and the person has nothing to do until the run pauses.
 */
export function reviewInProgress(state: Pick<ReviewScreenState, "state" | "execution">): boolean {
  if (state.execution.status === "interrupted") return false;
  return (
    state.execution.status === "running" ||
    state.state === "drafting" ||
    state.state === "reviewing" ||
    state.state === "revising"
  );
}

/**
 * Whether the host is retrying a failed step on its own (#2490). The run waits on nothing from the
 * person, so the draft stays locked and the screen says the review is still going.
 */
export function hostRetrying(
  state: Pick<ReviewScreenState, "state"> & Partial<Pick<ReviewScreenState, "providerFailure">>,
): boolean {
  return state.state === "provider-error" && state.providerFailure?.automaticRetry === true;
}

/** Whether the person has approved this run, so it is done rather than in progress. */
export function reviewFinished(state: Pick<ReviewScreenState, "state">): boolean {
  return state.state === "approved" || state.state === "exported";
}

/**
 * Whether the person can start another review of the same application: this run has ended, or it
 * waits for approval. A run can wait for approval with a draft no critique finished, when its
 * budget ran out first; approval is closed then, so a new review is the only way on.
 * Starting one adds a new run; this run, its approval and its export stay as they are.
 */
export function canStartNewReview(state: Pick<ReviewScreenState, "state">): boolean {
  return (
    state.state === "stopped" ||
    state.state === "budget-exhausted" ||
    state.state === "awaiting-approval" ||
    reviewFinished(state)
  );
}

/** The run panel's title for a finished run. */
export function finishedRunTitle(state: Pick<ReviewScreenState, "state">): string {
  return state.state === "exported" ? t`Done · approved and exported` : t`Done · approved`;
}

/** What the running review is doing, e.g. "The author is revising version 1 for round 2." */
export function runActivity(state: RunStatusInput): string {
  if (hostRetrying(state) && state.providerFailure != null) {
    const failed = state.providerFailure.step;
    return failed === "critic"
      ? t`Redakloop retries the critic on version ${state.artifact.version} shortly.`
      : failed === "revision"
        ? t`Redakloop retries the revision for round ${state.round} shortly.`
        : t`Redakloop retries the draft shortly.`;
  }
  const step =
    state.execution.step ??
    (state.state === "drafting"
      ? "author"
      : state.state === "reviewing"
        ? "critic"
        : state.state === "revising"
          ? "revision"
          : null);
  const version = state.artifact.version;
  return step === "author"
    ? t`The author is writing the draft.`
    : step === "critic"
      ? t`The critic is checking version ${version}.`
      : step === "revision"
        ? t`The author is revising version ${version} for round ${state.round}.`
        : t`The review is running.`;
}

/** What the running review is doing, and when it will need the person. */
export function inProgressStatus(state: RunStatusInput): ReviewStatusLine {
  const doing = runActivity(state);
  const until =
    state.setup.autopilot === true
      ? t`Autopilot keeps going until the draft is ready, a claim needs your call, or the round limit is reached.`
      : t`The review pauses here when it needs your decision.`;
  return {
    label: t`Review in progress · nothing to do yet`,
    detail: t`${doing} ${until} Approval and export open after that.`,
  };
}

/** Why approval waits when the run has stopped without a critique of the current draft. */
export function uncritiquedStatus(state: RunStatusInput): ReviewStatusLine {
  const label = t`Version ${state.artifact.version} has not been critiqued yet`;
  switch (state.state) {
    case "paused":
      return {
        label,
        detail: t`Resume the review so the critic can check it. Approval and export need a finished critique.`,
      };
    case "stopped":
      return {
        label,
        detail: t`The review stopped before the critic checked it. Start a new review to get a critiqued draft you can approve or export.`,
      };
    case "awaiting-approval":
      return {
        label,
        detail: t`The review ended before the critic checked this version, so it cannot be approved. Start a new review to get a checked draft you can approve.`,
      };
    default:
      return {
        label,
        detail: t`The critic did not finish checking it. Resume or retry the review; approval and export need a finished critique.`,
      };
  }
}

/**
 * The evidence-retrieval readout for an index that setup has not inspected. Runs index the
 * candidate's evidence when they start, so this is a note about timing, not a missing input.
 */
export function notIndexedRetrievalText(state: Pick<ReviewScreenState, "state">): string {
  return state.state === "collecting"
    ? t`Evidence will be indexed when the review starts`
    : t`Your career evidence is indexed and searched as the review runs`;
}
