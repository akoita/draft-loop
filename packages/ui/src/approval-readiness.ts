/** Safe renderer projection of one persisted application-readiness decision. */
export type ApprovalReadinessBlockerCode =
  | "incomplete-report-inputs"
  | "independent-review-incomplete"
  | "deterministic-error"
  | "report-error"
  | "unmet-rubric-threshold"
  | "disputed-dimension"
  | "missing-revision-effect";

export type ApprovalReadinessDimension =
  | "relevance"
  | "evidence"
  | "accuracy"
  | "differentiation"
  | "clarity"
  | "format"
  | "credibility";

/**
 * The deterministic checks a "deterministic-error" blocker can name, with the words the screens
 * use for each. A check code outside this list crosses without a name.
 */
export const approvalReadinessCheckLabels = {
  "uncovered-requirement": "requirement wording not found in the draft (word match)",
  "explicit-gap": "requirement marked as a gap",
  "unsupported-claim": "claim without evidence",
  "unsupported-quantification": "number without evidence",
  "duplicate-content": "repeated content",
  "missing-required-section": "missing section",
  "missing-cv-header": "CV header still shows placeholders such as [Your name]",
  "inconsistent-date": "inconsistent dates",
  "coverage-block-dropped": "covered requirement lost in a revision",
  "editorial-source-note": "copied source note",
  "editorial-fragment": "sentence fragment",
  "wrong-language": "text not in the document's language",
  "dense-bullet-series": "dense bullet series",
  "max-words-exceeded": "too many words",
  "max-length-exceeded": "too long",
  "max-characters-exceeded": "too many characters",
  "writing-policy-forbidden-term": "forbidden term (writing policy)",
  "writing-policy-forbidden-character": "forbidden character (writing policy)",
  "writing-policy-section-order": "section order (writing policy)",
  "writing-policy-ascii-punctuation": "punctuation (writing policy)",
} as const;
export type ApprovalReadinessCheck = keyof typeof approvalReadinessCheckLabels;
/**
 * Why the loop stopped, as the stopping decision records it (#1110), plus autopilot's conflict
 * pause, which the host marks from the run snapshot (#2013).
 */
export const approvalReadinessStopReasons = [
  "application-ready",
  "stable-convergence",
  "max-rounds",
  "budget-exhausted",
  "cancelled",
  "autopilot-conflict",
  "continue",
] as const;
export type ApprovalReadinessStopReason = (typeof approvalReadinessStopReasons)[number];

export interface ApprovalReadinessBlocker {
  readonly code: ApprovalReadinessBlockerCode;
  /** The deterministic check that failed, for a "deterministic-error" blocker. */
  readonly check?: ApprovalReadinessCheck;
  readonly dimension?: ApprovalReadinessDimension;
  readonly score?: number;
  readonly threshold?: number;
}

export interface ApprovalReadiness {
  readonly artifactId: string;
  readonly artifactVersion: number;
  readonly applicationReady: boolean;
  readonly blockers: readonly ApprovalReadinessBlocker[];
  /** True when a person approved this artifact past these failing checks. */
  readonly overridden?: true;
  /** The decision's stop reason; absent on a decision recorded before it crossed the bridge. */
  readonly stopReason?: ApprovalReadinessStopReason;
}

export function approvalReadinessForArtifact(
  readiness: ApprovalReadiness | null | undefined,
  artifact: { readonly id: string; readonly version: number },
): ApprovalReadiness | null {
  return readiness?.artifactId === artifact.id && readiness.artifactVersion === artifact.version
    ? readiness
    : null;
}

/** Fixed, content-free copy for the finite persisted blocker vocabulary. */
export function formatApprovalReadinessBlocker(blocker: ApprovalReadinessBlocker): string {
  if (
    blocker.code === "unmet-rubric-threshold" &&
    blocker.dimension !== undefined &&
    blocker.score !== undefined &&
    blocker.threshold !== undefined
  ) {
    const dimension = `${blocker.dimension[0]?.toUpperCase() ?? ""}${blocker.dimension.slice(1)}`;
    return `${dimension} score ${(blocker.score * 100).toFixed(0)}%; ${(blocker.threshold * 100).toFixed(0)}% required`;
  }
  if (blocker.code === "deterministic-error" && blocker.check !== undefined) {
    return `Validation check failed: ${approvalReadinessCheckLabels[blocker.check]}`;
  }
  const labels: Record<ApprovalReadinessBlockerCode, string> = {
    "incomplete-report-inputs": "Readiness report inputs are incomplete",
    "independent-review-incomplete": "Independent readiness review is incomplete",
    "deterministic-error": "A deterministic validation check blocks readiness",
    "report-error": "A readiness report finding blocks application readiness",
    "unmet-rubric-threshold": "A rubric threshold is not met",
    "disputed-dimension": "A readiness dimension remains disputed",
    "missing-revision-effect": "A required revision effect is missing",
  };
  return labels[blocker.code];
}

export const approvalReadinessGuidance =
  "Accepting or rejecting a finding records your decision but does not change the draft, so the check behind it stays unmet until a revision fixes it. A low score reflects this check, not a confirmed candidate gap; token matching can miss equivalent phrasing. Review the requirements and coverage evidence, then request a revision when appropriate. If you have checked the draft and still want it, use Approve with override: it records your reason, and the override stays in the run history.";
