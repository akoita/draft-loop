/**
 * Bridge contract for the requirement coverage shown in the review panel.
 *
 * The host projects the latest same-round critic judgement from the run snapshot with the same
 * application helper the CLI uses. Ids, enumerated statuses, counts, the critic's user-visible
 * rationale, and the text of each job requirement as the run recorded it cross the bridge; no
 * block text or filesystem path does. The renderer resolves section titles from the artifact
 * it already holds.
 */

export const coverageStatuses = [
  "covered",
  "needs-judgement",
  "uncovered",
  "explicit-gap",
] as const;
export type CoverageStatus = (typeof coverageStatuses)[number];

export const coverageBases = [
  "lexical",
  "protected-rule",
  "semantic-candidate",
  "judgement",
] as const;
export type CoverageBasis = (typeof coverageBases)[number];

/**
 * What a run checked: one of the brief's requirements, which relevance is scored on, or one of
 * its responsibilities, which coverage checks beside them.
 */
export const coverageRequirementKinds = ["requirement", "responsibility"] as const;
export type CoverageRequirementKind = (typeof coverageRequirementKinds)[number];

export interface CoverageEvidenceView {
  /** A block of the draft the assessment cites. */
  readonly blockId: string;
}

export interface CoverageAssessmentView {
  readonly requirementId: string;
  /** The job requirement as the run recorded it; absent when the run's context has no text. */
  readonly requirementText?: string;
  /** Requirement or responsibility; absent for a run that started without a reviewed brief. */
  readonly kind?: CoverageRequirementKind;
  readonly status: CoverageStatus;
  readonly basis: CoverageBasis;
  readonly evidence: readonly CoverageEvidenceView[];
  readonly rationale: string;
}

/** Content-free counts of the critic's coverage verdicts. */
export interface CoverageSummaryView {
  readonly judged: number;
  readonly satisfied: number;
  readonly notSatisfied: number;
  readonly invalid: number;
  readonly unanswered: number;
}

export interface ReviewCoverageView {
  readonly instructionsVersion: string | null;
  readonly summary: CoverageSummaryView;
  readonly assessments: readonly CoverageAssessmentView[];
}
/** Longer requirement text is cut by the host before it crosses the bridge. */
export const maximumCoverageRequirementTextLength = 2_000;

/** The CLI's wording for how an assessment was reached. */
export const coverageBasisLabels: Readonly<Record<CoverageBasis, string>> = Object.freeze({
  lexical: "matching wording",
  "protected-rule": "strict rule",
  "semantic-candidate": "semantic candidate (needs judgement)",
  judgement: "critic judgement",
});

/** Words, not colour, carry the status. */
export const coverageStatusLabels: Readonly<Record<CoverageStatus, string>> = Object.freeze({
  covered: "Covered",
  "needs-judgement": "Needs judgement",
  uncovered: "Uncovered",
  "explicit-gap": "Explicit gap",
});
