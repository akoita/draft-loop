import { plural, t } from "@lingui/core/macro";
import type { ApprovalReadiness } from "./approval-readiness.js";
import { WORD_MATCH_COVERAGE_CODE } from "./finding-decision-help.js";
import { isConfirmedCoverageGap } from "./known-gaps.js";
import { isUnresolvedFinding, type ReviewFinding, type ReviewRunState } from "./model.js";

/**
 * The "What now" box at the end of a CV review on the simple path (#3637): one sentence on where
 * the review stands and one action. A confirmed requirement gap never blocks here: no revision can
 * fill it, so Approve records it as a known gap and approves in the same tap. Claims to check and
 * final checks that want a reason still wait for the person.
 *
 * - `points`: blocking findings other than confirmed gaps need the person's decision.
 * - `ready`: nothing but confirmed gaps stands between the draft and approval.
 * - `checks`: a final check other than the word match fails, so approving needs a reason.
 * - `ended`: the review stopped before approval, so this draft cannot be approved.
 */
/** A requirement the critic confirmed the evidence does not cover, shown as one to prepare for. */
export interface ReviewEndGap {
  readonly id: string;
  /** The requirement's words, or the finding's message when no requirement was resolved. */
  readonly requirement: string;
}

export type ReviewEndBox =
  | { readonly kind: "points"; readonly count: number; readonly gaps: readonly ReviewEndGap[] }
  | {
      readonly kind: "ready";
      /** Confirmed gaps, settled or not; Approve settles the pending ones first. */
      readonly gaps: readonly ReviewEndGap[];
      readonly pendingGapIds: readonly string[];
      readonly suggestions: number;
    }
  | { readonly kind: "checks" }
  /**
   * `reopens`: the run stopped on its budget but never reached approval (#3639); resuming it only
   * finishes that move, so its draft can still be approved and nothing more is spent.
   */
  | { readonly kind: "ended"; readonly reopens: boolean };

export interface ReviewEndBoxInputs {
  readonly simplePath: boolean;
  readonly state: ReviewRunState;
  readonly hasArtifact: boolean;
  readonly reviewComplete: boolean;
  /** True while a step runs or the host retries one: the review is not waiting on the person. */
  readonly working: boolean;
  readonly approved: boolean;
  readonly findings: readonly ReviewFinding[];
  readonly readiness: Pick<ApprovalReadiness, "applicationReady" | "blockers"> | null;
}

/** True when every failing final check is the word match a confirmed gap explains. */
export function onlyWordMatchFails(
  readiness: Pick<ApprovalReadiness, "applicationReady" | "blockers"> | null,
): boolean {
  if (readiness === null || readiness.applicationReady) return true;
  return readiness.blockers.every(
    (blocker) =>
      blocker.code === "deterministic-error" && blocker.check === WORD_MATCH_COVERAGE_CODE,
  );
}

/** The box for this review, or null when it shows nothing (detail view, running, approved). */
export function reviewEndBox(inputs: ReviewEndBoxInputs): ReviewEndBox | null {
  if (
    !inputs.simplePath ||
    !inputs.hasArtifact ||
    !inputs.reviewComplete ||
    inputs.working ||
    inputs.approved
  ) {
    return null;
  }
  if (inputs.state === "stopped" || inputs.state === "budget-exhausted") {
    return { kind: "ended", reopens: inputs.state === "budget-exhausted" };
  }
  if (inputs.state !== "awaiting-approval") return null;
  const unresolved = inputs.findings.filter(isUnresolvedFinding);
  const points = unresolved.filter(
    (finding) => finding.severity === "error" && !isConfirmedCoverageGap(finding),
  );
  const gapFindings = inputs.findings.filter(isConfirmedCoverageGap);
  const gaps = gapFindings.map(({ id, requirement, message }) => ({
    id,
    requirement: requirement?.text?.trim() || message,
  }));
  if (points.length > 0) return { kind: "points", count: points.length, gaps };
  const wordMatchOnly = onlyWordMatchFails(inputs.readiness);
  const readinessFails = inputs.readiness !== null && !inputs.readiness.applicationReady;
  if (!wordMatchOnly || (readinessFails && gaps.length === 0)) return { kind: "checks" };
  return {
    kind: "ready",
    gaps,
    pendingGapIds: gapFindings.filter(isUnresolvedFinding).map(({ id }) => id),
    suggestions: unresolved.filter((finding) => finding.severity === "warning").length,
  };
}

export interface ReviewEndBoxText {
  readonly title: string;
  readonly detail: string;
  /** The main button's label, or null when the box offers no action. */
  readonly action: string | null;
  /** What the main button does, said once under it; null without one. */
  readonly effect: string | null;
}

/** The heading over the gaps, or null when there are none to show. */
export function reviewEndGapsHeading(box: ReviewEndBox): string | null {
  if ((box.kind !== "ready" && box.kind !== "points") || box.gaps.length === 0) return null;
  return plural(box.gaps.length, { one: "# to prepare for", other: "# to prepare for" });
}

/** True when the box lists the confirmed gaps, so the findings queue leaves them out. */
export function reviewEndBoxListsGaps(box: ReviewEndBox | null): boolean {
  return box !== null && (box.kind === "ready" || box.kind === "points") && box.gaps.length > 0;
}

/** The box's words. `downloads` is true when Approve also downloads the CV. */
export function reviewEndBoxText(box: ReviewEndBox, downloads: boolean): ReviewEndBoxText {
  switch (box.kind) {
    case "points":
      return {
        title: plural(box.count, {
          one: "# point needs your OK",
          other: "# points need your OK",
        }),
        detail: t`The reviewer flagged them in your CV. Keep or change each one, then approve.`,
        action: t`Look at them`,
        effect: null,
      };
    case "ready":
      return {
        title: t`Your CV is ready to send`,
        detail:
          box.gaps.length === 0
            ? t`The review is done and nothing in it needs your OK.`
            : plural(box.gaps.length, {
                one: "The review is done. # requirement of the job has no evidence in your documents: something to prepare for, not a reason to skip this job.",
                other:
                  "The review is done. # requirements of the job have no evidence in your documents: things to prepare for, not reasons to skip this job.",
              }),
        action: downloads ? t`Approve and download PDF` : t`Approve`,
        effect:
          box.pendingGapIds.length === 0
            ? box.suggestions === 0
              ? null
              : plural(box.suggestions, {
                  one: "# optional suggestion stays under Findings.",
                  other: "# optional suggestions stay under Findings.",
                })
            : t`Approving keeps these requirements in the run history as known gaps.`,
      };
    case "checks":
      return {
        title: t`One last check before you approve`,
        detail: t`A final check on the draft still fails. If you have read the draft and want it as it is, approve it with a short reason.`,
        action: t`Approve with a reason`,
        effect: t`Your reason is kept in the run history.`,
      };
    case "ended":
      if (box.reopens) {
        return {
          title: t`This review used its budget`,
          detail: t`It stopped before handing you its last reviewed draft. Open it to approve that draft for free, start a new review, or leave it as it is.`,
          action: t`Open it for approval`,
          effect: null,
        };
      }
      return {
        title: t`This review stopped before approval`,
        detail: t`This draft can't be approved any more. Start a new review to get a CV you can approve, or leave it as it is.`,
        action: null,
        effect: null,
      };
  }
}

/** The ended box's other choices: a new review and leaving the run as it is (#3639). */
export const reviewEndedChoices = {
  newReview: (): string => t`Start a new review`,
  newReviewEffect: (): string =>
    t`A new review writes a fresh draft from your newest profile and asks you to confirm its price first.`,
  leave: (): string => t`Leave it as it is`,
  left: (): string =>
    t`This review stays as it is and spends nothing more. Its draft stays in Run details, where you can start a new review any time.`,
  showChoices: (): string => t`Show the choices again`,
};
