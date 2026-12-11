import type { DraftArtifact } from "@draft-loop/schemas";

import { singlePrecedenceSentence } from "./author-single-limit-prompts.js";

/**
 * Prompt text and input of `cli-author-v26` (#3764). A review ended with a revised CV above its
 * page target whose bullets undersold the work. A revision was never told how long the draft is,
 * and its patch instruction says to leave every block no finding concerns as it is, so a patch
 * could only grow the CV. v26 sends the draft's word count with the room a two-page CV has, lets
 * a revision cut the least relevant blocks, and asks bullets to state a limited scope in positive
 * words instead of a clause about what is absent.
 */

/** The words a two-page CV holds: the upper end of the length the prompt asks for. */
export const twoPageRoomWords = 1_700;

/** How long the draft under revision is, and the room its page target gives. */
export interface AuthorDraftLength {
  /** Words in the draft's blocks, counted as the length check counts them. */
  readonly words: number;
  /** Words a CV of this page target holds. */
  readonly room: number;
}

function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed === "" ? 0 : trimmed.split(/\s+/u).length;
}

/**
 * The length a revision of this draft is told about. A one-page run gets none: its prompt gives
 * counts of lines and bullets, not a word room.
 */
export function authorDraftLength(
  artifact: Pick<DraftArtifact, "sections"> | null,
  pageTarget: "one-page" | "two-page" | undefined,
): AuthorDraftLength | undefined {
  if (artifact === null || pageTarget === "one-page") return undefined;
  const words = artifact.sections
    .flatMap(({ blocks }) => blocks)
    .reduce((total, { text }) => total + wordCount(text), 0);
  return { words, room: twoPageRoomWords };
}

/** Added to the author prompt from `cli-author-v26`: what `draftLength` is and what it asks. */
export const draftLengthInstructions =
  " When draftLength is present, this is a revision: draftLength.words is the word count of currentArtifact and draftLength.room is what a CV of this page target holds. When words is above room, the revision must end shorter than it started: answer the findings, then shorten, merge or delete the blocks least relevant to the job, removing more words than you add, until the CV is close to room. In a patch these cuts are edits too, and they are the one exception to leaving a block no finding concerns as it is. When words is within room, stay within it: make room for what a finding asks you to add by shortening the least relevant blocks. Never cut a block an accepted finding asks for, the only block that states a job requirement, or a role's title, employer and dates.";

/** Added to the author prompt from `cli-author-v26`: a limited scope is stated, not apologised for. */
export const positiveScopeInstructions =
  " In a bullet or a project line, state what the candidate did and the scope the evidence gives it in positive words, such as on staging, self-hosted or as a prototype. Do not add a clause about what is not yet built, not yet live, not executed, unfinished or still to do: a reader takes such a clause for a weakness, and the scope words already keep the claim true. When only part of a piece of work was done, write that part alone. This never allows a claim wider than its evidence.";

/**
 * v26's guidance: v25's guidance with the two rules above placed before its closing precedence
 * sentence. Throws when v25 no longer ends with that sentence, so the rules cannot land after it.
 */
export function revisionLengthGuidance(v25Guidance: string): string {
  if (!v25Guidance.endsWith(singlePrecedenceSentence)) {
    throw new Error("cli-author-v26 cannot find the precedence sentence that ends v25's guidance.");
  }
  return `${v25Guidance.slice(0, -singlePrecedenceSentence.length)}${positiveScopeInstructions}${draftLengthInstructions}${singlePrecedenceSentence}`;
}
