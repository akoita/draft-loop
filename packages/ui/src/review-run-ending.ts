import { type RunEnding, type RunEndingFacts, runEnding } from "@draft-loop/domain/run-ending";

import { approvalReadinessForArtifact } from "./approval-readiness.js";
import { isConfirmedCoverageGap } from "./known-gaps.js";
import { isUnresolvedFinding, type ReviewScreenState } from "./model.js";
import { onlyWordMatchFails } from "./review-end-box.js";

type RunEndingSource = Pick<
  ReviewScreenState,
  | "state"
  | "execution"
  | "artifact"
  | "reviewComplete"
  | "checkedVersion"
  | "setAside"
  | "revisionBlocked"
  | "round"
  | "findings"
  | "approvalReadiness"
  | "providerTransmissionPreflight"
> &
  Partial<Pick<ReviewScreenState, "providerFailure">>;

/** The facts the review screen holds about its run, as the ending function reads them (#3682). */
export function reviewRunEndingFacts(
  state: RunEndingSource,
  options: { readonly setAside?: boolean } = {},
): RunEndingFacts {
  const readiness = approvalReadinessForArtifact(state.approvalReadiness, state.artifact);
  const failure = state.providerFailure ?? null;
  return {
    state: state.state,
    running: state.execution.status === "running",
    interrupted: state.execution.status === "interrupted",
    hasDraft: state.artifact.version > 0,
    currentVersionChecked: state.reviewComplete,
    checkedVersionAvailable: (state.checkedVersion ?? null) !== null,
    providerFailure:
      failure === null
        ? null
        : { automaticRetry: failure.automaticRetry, actions: failure.availableActions },
    roundsLeft: state.round < state.providerTransmissionPreflight.budget.maxRounds,
    revisionClosed: (state.revisionBlocked ?? null) !== null,
    pointsToDecide: state.findings.filter(
      (finding) =>
        isUnresolvedFinding(finding) &&
        finding.severity === "error" &&
        !isConfirmedCoverageGap(finding),
    ).length,
    finalCheckFails: !onlyWordMatchFails(readiness),
    setAside: options.setAside ?? state.setAside ?? false,
  };
}

/** Where the review screen's run rests and what it offers. */
export function reviewRunEnding(
  state: RunEndingSource,
  options: { readonly setAside?: boolean } = {},
): RunEnding {
  return runEnding(reviewRunEndingFacts(state, options));
}
