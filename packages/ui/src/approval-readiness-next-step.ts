import { plural, t } from "@lingui/core/macro";

import type { ReviewFinding } from "./model.js";

/**
 * One line under failing final checks saying what the person's decisions did and what can still
 * change the outcome (#3419). A decision is recorded on the draft but does not change it, so the
 * checks computed on that draft keep failing until a revision, a new review or an override.
 */

/** Blocking findings the person has rejected or overridden on the current draft. */
export function decidedBlockingFindings(
  findings: readonly Pick<ReviewFinding, "severity" | "decision">[],
): number {
  return findings.filter(
    ({ severity, decision }) =>
      severity === "error" && (decision === "rejected" || decision === "overridden"),
  ).length;
}

export function approvalReadinessNextStep(input: {
  readonly decidedBlocking: number;
  readonly revisionAvailable: boolean;
}): string {
  const remedy = input.revisionAvailable
    ? t`Request a revision to change the draft, or use Approve with override and give your reason.`
    : t`No revision is left in this run: start a new review, or use Approve with override and give your reason.`;
  if (input.decidedBlocking === 0) return remedy;
  const decided = plural(input.decidedBlocking, {
    one: "Your decision on # blocking finding is recorded, but the draft has not changed, so these checks still fail.",
    other:
      "Your decisions on # blocking findings are recorded, but the draft has not changed, so these checks still fail.",
  });
  return `${decided} ${remedy}`;
}
