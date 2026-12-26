import type { RunEnding, RunEndingCost } from "@draft-loop/domain/run-ending";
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
 * - `ended`: the review stopped before approval (#3686): it offers its checked version back, opens
 *   a budget stop for approval, or, with nothing checked, a new review.
 */
/** A requirement the critic confirmed the evidence does not cover, shown as one to prepare for. */
export interface ReviewEndGap {
  readonly id: string;
  /** The requirement's words, or the finding's message when no requirement was resolved. */
  readonly requirement: string;
}

export type ReviewEndBox =
  | {
      readonly kind: "points";
      readonly count: number;
      readonly gaps: readonly ReviewEndGap[];
      /** True when the run can take no more revisions, so a change waits for a new review (#3699). */
      readonly noRevision: boolean;
      /** True when every point is accepted, so only a revision is left to ask for. */
      readonly waitsForRevision: boolean;
    }
  | {
      readonly kind: "ready";
      /** Confirmed gaps, settled or not; Approve settles the pending ones first. */
      readonly gaps: readonly ReviewEndGap[];
      readonly pendingGapIds: readonly string[];
      readonly suggestions: number;
    }
  | { readonly kind: "checks" }
  | {
      readonly kind: "ended";
      /** What ended it: the person's stop, the budget, a version left unchecked, or a failure. */
      readonly reason: ReviewEndedReason;
      /**
       * The main action: bring the checked version back, open a budget stop for approval (#3639),
       * or start a new review when nothing was checked.
       */
      readonly main: "return-to-checked" | "open-for-approval" | "new-review";
      /** The checked version the main action brings back; null for the other actions. */
      readonly checkedVersion: number | null;
    };

export type ReviewEndedReason = "stopped" | "budget" | "unchecked" | "failed";

const endedReasons: Readonly<Partial<Record<RunEnding["kind"], ReviewEndedReason>>> = {
  stopped: "stopped",
  "budget-stopped": "budget",
  unchecked: "unchecked",
  "provider-unrecoverable": "failed",
};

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
  /** Where the run rests (`reviewRunEnding`); its ended kinds decide the ended box. */
  readonly ending?: Pick<RunEnding, "kind" | "main"> | null;
  /** The newest checked version, which the ended box offers back. */
  readonly checkedVersion?: number | null;
  /** True when the run's rounds, cost or time leave no room for another revision (#3699). */
  readonly revisionClosed?: boolean;
  /**
   * True when the final checks fail only on "left out" findings the person set aside, so their
   * decisions are the override and the box reads as ready (#3762).
   */
  readonly setAsideSettled?: boolean;
}

/** The ended box for a run that rests in an ended kind, or null for any other. */
function endedBox(inputs: ReviewEndBoxInputs): ReviewEndBox | null {
  const ending =
    inputs.ending ??
    (inputs.state === "stopped"
      ? ({ kind: "stopped", main: { action: "new-review", cost: "paid" } } as const)
      : inputs.state === "budget-exhausted"
        ? ({ kind: "budget-stopped", main: { action: "open-for-approval", cost: "free" } } as const)
        : null);
  const reason = ending === null ? undefined : endedReasons[ending.kind];
  if (ending === null || reason === undefined) return null;
  const action = ending.main?.action;
  const main =
    action === "return-to-checked" || action === "open-for-approval" ? action : "new-review";
  return {
    kind: "ended",
    reason,
    main,
    checkedVersion: main === "return-to-checked" ? (inputs.checkedVersion ?? null) : null,
  };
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
  if (!inputs.simplePath || !inputs.hasArtifact || inputs.working || inputs.approved) return null;
  // An ended run is shown whether or not its current version was checked (#3678).
  const ended = endedBox(inputs);
  if (ended !== null) return ended;
  if (!inputs.reviewComplete || inputs.state !== "awaiting-approval") return null;
  const unresolved = inputs.findings.filter(isUnresolvedFinding);
  const points = unresolved.filter(
    (finding) => finding.severity === "error" && !isConfirmedCoverageGap(finding),
  );
  const gapFindings = inputs.findings.filter(isConfirmedCoverageGap);
  const gaps = gapFindings.map(({ id, requirement, message }) => ({
    id,
    requirement: requirement?.text?.trim() || message,
  }));
  if (points.length > 0) {
    // An accepted point waits for the revision, not for the person, while one is left.
    const undecided = points.filter(
      ({ decision }) => inputs.revisionClosed === true || decision !== "accepted",
    ).length;
    return {
      kind: "points",
      count: undecided === 0 ? points.length : undecided,
      gaps,
      noRevision: inputs.revisionClosed === true,
      waitsForRevision: undecided === 0,
    };
  }
  const wordMatchOnly = onlyWordMatchFails(inputs.readiness);
  const readinessFails = inputs.readiness !== null && !inputs.readiness.applicationReady;
  if (inputs.setAsideSettled !== true && (!wordMatchOnly || (readinessFails && gaps.length === 0)))
    return { kind: "checks" };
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
      if (box.waitsForRevision) {
        return {
          title: plural(box.count, {
            one: "# accepted point waits for a revision",
            other: "# accepted points wait for a revision",
          }),
          detail: t`Your decisions are saved, and nothing changes in your CV until you request a revision. You can approve once it has fixed what you accepted.`,
          action: t`Request revision`,
          effect: null,
        };
      }
      return {
        title: plural(box.count, {
          one: "# point needs your OK",
          other: "# points need your OK",
        }),
        detail: box.noRevision
          ? t`This review can't revise any more, so keep each point as it is to approve, or start a new review to change it.`
          : t`Keep or change each point the reviewer flagged in your CV, then approve.`,
        action: plural(box.count, { one: "Look at it", other: "Look at them" }),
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
      return endedText(box);
  }
}

function endedText(box: Extract<ReviewEndBox, { kind: "ended" }>): ReviewEndBoxText {
  if (box.main === "open-for-approval") {
    return {
      title: t`This review used its budget`,
      detail: t`It stopped before handing you its last reviewed draft. Open it to approve that draft for free, start a new review, or leave it as it is.`,
      action: t`Open it for approval`,
      effect: null,
    };
  }
  if (box.main === "return-to-checked") {
    const version = box.checkedVersion;
    const action =
      version === null ? t`Bring back the checked version` : t`Bring back version ${version}`;
    const effect = t`It waits for your approval again. Nothing runs and nothing is spent.`;
    switch (box.reason) {
      case "stopped":
        return {
          title: t`You stopped this review`,
          detail: t`Nothing more runs or is spent. Its last checked version can still be approved: bring it back, start a new review, or leave it as it is.`,
          action,
          effect,
        };
      case "failed":
        return {
          title: t`The review could not finish`,
          detail: t`A model failed for good, but your last checked version is safe. Bring it back to approve it, start a new review, or leave it as it is.`,
          action,
          effect,
        };
      default:
        return {
          title: t`The newest version was never checked`,
          detail: t`The review ran out of budget before the critic checked it, so it can't be approved. Your last checked version can: bring it back, start a new review, or leave it as it is.`,
          action,
          effect,
        };
    }
  }
  switch (box.reason) {
    case "failed":
      return {
        title: t`The review could not finish`,
        detail: t`A model failed for good before any version was checked. Start a new review to get a CV you can approve, or leave it as it is.`,
        action: null,
        effect: null,
      };
    case "unchecked":
      return {
        title: t`This version was never checked`,
        detail: t`The review ran out of budget before the critic checked it, so it can't be approved. Start a new review to get a CV you can approve, or leave it as it is.`,
        action: null,
        effect: null,
      };
    default:
      return {
        title: t`This review stopped before approval`,
        detail: t`This draft can't be approved any more. Start a new review to get a CV you can approve, or leave it as it is.`,
        action: null,
        effect: null,
      };
  }
}

/** What a choice costs, as the box labels it next to the choice. */
export function reviewEndCostLabel(cost: RunEndingCost): string {
  switch (cost) {
    case "free":
      return t`Free`;
    case "run-budget":
      return t`Uses this review's budget`;
    case "paid":
      return t`Paid`;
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
