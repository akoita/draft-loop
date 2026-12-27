/**
 * Bridge contract for Check my letter (#3280): the candidate's own cover letter goes to the host
 * once, on their press, and comes back as findings: claims their approved facts do not support,
 * requirements not answered yet, and wording that reads as machine-made. The host never stores
 * the letter, and nothing here rewrites it.
 */

/** The longest letter one check reads, as the API's `maximumCoverLetterCheckCharacters`. */
export const maximumCoverLetterCheckCharacters = 8_000;

export const coverLetterCheckSkipReasons = [
  "model_calls_paused",
  "model_unavailable",
  "consent_required",
  "no_facts",
] as const;
export type CoverLetterCheckSkipReason = (typeof coverLetterCheckSkipReasons)[number];

export const coverLetterClaimReasons = [
  "no_supporting_fact",
  "number_not_in_fact",
  "joins_different_roles",
] as const;
export type CoverLetterClaimReason = (typeof coverLetterClaimReasons)[number];

export const coverLetterWordingCodes = [
  "job_ad_echo",
  "empty_superlative",
  "stock_phrase",
  "heavy_dashes",
  "list_of_three",
  "mirrored_openings",
  "word_count",
  "planted_word",
] as const;
export type CoverLetterWordingCode = (typeof coverLetterWordingCodes)[number];

export interface CoverLetterCheckFactView {
  readonly factId: string;
  readonly text: string;
}

export interface CoverLetterClaimFindingView {
  readonly paragraph: number;
  readonly sentence: string;
  readonly about: "candidate" | "employer";
  readonly reason: CoverLetterClaimReason;
  /** For number_not_in_fact: the numbers no approved fact states. */
  readonly numbers: readonly string[];
  readonly closestFact: CoverLetterCheckFactView | null;
}

export interface CoverLetterCheckView {
  readonly claims: {
    readonly status: "checked" | "skipped";
    readonly reason: CoverLetterCheckSkipReason | null;
    readonly checkedSentences: number;
    readonly findings: readonly CoverLetterClaimFindingView[];
  };
  readonly requirements: {
    readonly source: "kit" | "brief" | "none";
    readonly total: number;
    readonly unanswered: readonly {
      readonly requirementId: string;
      readonly text: string;
      readonly facts: readonly CoverLetterCheckFactView[];
    }[];
  };
  readonly wording: readonly {
    readonly code: CoverLetterWordingCode;
    readonly paragraph: number | null;
    readonly sentence: string | null;
    readonly match: string | null;
  }[];
}

export interface CoverLetterCheckInput {
  readonly workspaceId: string;
  readonly applicationId: string;
  readonly text: string;
}

export interface CoverLetterCheckResult {
  readonly workspaceId: string;
  readonly applicationId: string;
  readonly check: CoverLetterCheckView;
}
