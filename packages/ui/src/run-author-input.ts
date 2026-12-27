/**
 * What the run's latest author step was sent, as the review screen shows it.
 *
 * The host reads the run's recorded `run.author-input` event and resolves each unmatched
 * requirement id to its text, falling back to the id, so only counts and requirement texts cross
 * the bridge. Runs that recorded no author input keep the review exactly as before.
 */

export interface RunAuthorInputView {
  readonly sentChunkCount: number;
  readonly sentFactCount: number;
  /** Eligible chunks across the run's pinned sources; absent without a knowledge selection. */
  readonly knowledgeChunkCount?: number;
  /** Candidate facts of the run's pinned profile; absent when no profile is pinned. */
  readonly knowledgeFactCount?: number;
  /** Texts of the requirements that matched no sent item, at most 50. */
  readonly unmatchedRequirements: readonly string[];
  /** The candidate's own direction for this round's author, as they gave it. */
  readonly candidateDirection?: RunAuthorInputDirectionView;
}

/** What the candidate asked of the author for the round, and when. */
export interface RunAuthorInputDirectionView {
  readonly text: string;
  readonly createdAt: string;
}

/** The most unmatched requirements the review lists. */
const maximumUnmatchedRequirements = 50;

/**
 * The view the host sends for a recorded author input: unmatched ids resolved to requirement
 * text, falling back to the id, and capped at the bridge limit.
 */
export function runAuthorInputView(
  input: {
    readonly sentChunkCount: number;
    readonly sentFactCount: number;
    readonly knowledgeChunkCount?: number;
    readonly knowledgeFactCount?: number;
    readonly unmatchedRequirementIds: readonly string[];
    readonly candidateDirection?: RunAuthorInputDirectionView;
  },
  requirementTexts: ReadonlyMap<string, string>,
): RunAuthorInputView {
  return {
    sentChunkCount: input.sentChunkCount,
    sentFactCount: input.sentFactCount,
    ...(input.knowledgeChunkCount === undefined
      ? {}
      : { knowledgeChunkCount: input.knowledgeChunkCount }),
    ...(input.knowledgeFactCount === undefined
      ? {}
      : { knowledgeFactCount: input.knowledgeFactCount }),
    ...(input.candidateDirection === undefined
      ? {}
      : { candidateDirection: input.candidateDirection }),
    // Identical texts read as one requirement, and the renderer keys list items by text.
    unmatchedRequirements: [
      ...new Set(input.unmatchedRequirementIds.map((id) => requirementTexts.get(id) ?? id)),
    ].slice(0, maximumUnmatchedRequirements),
  };
}
