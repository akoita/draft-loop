import type { AuthorRequest } from "@draft-loop/orchestrator";
import type { AuthorGroundingGuideEntry } from "./author-grounding.js";
import type { AuthorPageFit } from "./author-page-fit.js";
import {
  adjudicatedRevisionInstructions,
  authorGroundingGuideInstructions,
  authorGuidance,
  authorPatchInstructions,
  authorRetryInstructions,
  authorRevisionInstructions,
  authorSystemPrompt,
  claimCoverageInstructions,
  pageFitInstructions,
} from "./author-prompt-text.js";
import type { AuthorDraftLength } from "./author-revision-length.js";
import type { AuthorRevision } from "./author-revision-memory.js";
import type { AuthorCvSelection } from "./cv-selection-author-input.js";

/** The per-generation output-token cap the prompt states and the request sends. */
export type AuthorOutputBudget = Readonly<{ readonly maxOutputTokens: number }>;

/** The cap of a run whose author profile sets none. */
const defaultOutputBudget: AuthorOutputBudget = Object.freeze({ maxOutputTokens: 32_768 });

function authorOutputBudgetInstructions({ maxOutputTokens }: AuthorOutputBudget): string {
  return ` The maximum generated output for this request is ${maxOutputTokens} tokens, including JSON structure and claim text, not just visible CV prose. Return one compact JSON proposal matching the requested schema, without Markdown fences, commentary, or repeated copies of the proposal. This cap leaves room for a complete CV and its JSON structure: use the room the job's evidence needs. Avoid redundant claims and repeated copies, but never drop distinct supported facts, job-relevant accomplishments, required sections, chronology, or evidence citations to save tokens. These constraints apply on every attempt, including factuality corrections.`;
}

/**
 * The prompt version a new run records for each role. There is one prompt per role: a run that
 * recorded an earlier version continues on the current one.
 */
export function promptTemplateVersion(role: "author" | "critic"): string {
  return role === "author" ? "cli-author-v28" : "cli-critic-v13";
}

type PendingAdjudication = NonNullable<AuthorRequest["pendingAdjudication"]>;

export interface AuthorAdjudicationPrompt {
  readonly systemPrompt: string;
  /** The end of `systemPrompt` that only this call carries; what comes before it repeats. */
  readonly callInstructions: string;
  readonly providerInput: Readonly<{
    readonly outputBudget: AuthorOutputBudget;
    readonly groundingGuide: readonly AuthorGroundingGuideEntry[];
    readonly pendingAdjudication?: PendingAdjudication;
    readonly retryFeedback?: NonNullable<AuthorRequest["retryFeedback"]>;
    readonly revision?: AuthorRevision;
    readonly requirementCoverage?: NonNullable<AuthorRequest["requirementCoverage"]>;
    /** The candidate's instructions for this revision: delimited from evidence and never a fact. */
    readonly candidateDirection?: Readonly<{ readonly instructions: string }>;
    /** The reviewed application plan: guidance for what leads and what to cut, never evidence. */
    readonly applicationPlan?: NonNullable<AuthorRequest["applicationPlan"]>;
    /** The run's CV selection: what to include, never evidence. */
    readonly cvSelection?: AuthorCvSelection;
    /** The length of the draft under revision and its room. */
    readonly draftLength?: AuthorDraftLength;
    /** The measured overflow a shortening request removes. */
    readonly pageFit?: AuthorPageFit;
  }>;
}

/** What one author call is about; a member the round does not have is left out. */
export interface AuthorPromptInput {
  readonly pendingAdjudication?: AuthorRequest["pendingAdjudication"];
  readonly retryFeedback?: AuthorRequest["retryFeedback"];
  readonly groundingGuide?: readonly AuthorGroundingGuideEntry[];
  /** An in-process rejected proposal and its validation report, for the author to revise. */
  readonly revision?: AuthorRevision | undefined;
  /** The author profile's own cap, in place of the default one. */
  readonly maxOutputTokens?: number | undefined;
  readonly requirementCoverage?: AuthorRequest["requirementCoverage"];
  readonly candidateDirection?: AuthorRequest["candidateDirection"];
  /** `patch` asks for block-level edits instead of a whole proposal. */
  readonly revisionMode?: "patch" | undefined;
  readonly applicationPlan?: AuthorRequest["applicationPlan"];
  readonly cvSelection?: AuthorCvSelection | undefined;
  /** The length of the draft a revision starts from. */
  readonly draftLength?: AuthorDraftLength | undefined;
  /** Makes a patch request one that only shortens. */
  readonly pageFit?: AuthorPageFit | undefined;
}

const runInstructions = `${authorGroundingGuideInstructions}${claimCoverageInstructions}${Object.values(authorGuidance).join("")}`;

/** Build one author call's instructions and the input members that go with them. */
export function createAuthorAdjudicationPrompt({
  pendingAdjudication,
  retryFeedback,
  groundingGuide = [],
  revision,
  maxOutputTokens,
  requirementCoverage,
  candidateDirection,
  revisionMode,
  applicationPlan,
  cvSelection,
  draftLength,
  pageFit,
}: AuthorPromptInput = {}): AuthorAdjudicationPrompt {
  const outputBudget = maxOutputTokens === undefined ? defaultOutputBudget : { maxOutputTokens };
  const patches = revisionMode === "patch";
  const shortens = patches && pageFit !== undefined;
  const callInstructions = [
    pendingAdjudication === undefined ? "" : adjudicatedRevisionInstructions,
    retryFeedback === undefined ? "" : authorRetryInstructions,
    revision === undefined ? "" : authorRevisionInstructions,
    patches ? authorPatchInstructions : "",
    shortens ? pageFitInstructions : "",
  ].join("");
  return {
    systemPrompt: `${authorSystemPrompt}${authorOutputBudgetInstructions(outputBudget)}${runInstructions}${callInstructions}`,
    callInstructions,
    providerInput: {
      outputBudget,
      groundingGuide,
      ...(pendingAdjudication === undefined ? {} : { pendingAdjudication }),
      ...(retryFeedback === undefined ? {} : { retryFeedback }),
      ...(revision === undefined ? {} : { revision }),
      ...(requirementCoverage === undefined || requirementCoverage.length === 0
        ? {}
        : { requirementCoverage }),
      ...(candidateDirection === undefined
        ? {}
        : { candidateDirection: { instructions: candidateDirection.text } }),
      ...(applicationPlan === undefined ? {} : { applicationPlan }),
      ...(cvSelection === undefined ? {} : { cvSelection }),
      ...(draftLength === undefined || shortens ? {} : { draftLength }),
      ...(shortens ? { pageFit } : {}),
    },
  };
}
