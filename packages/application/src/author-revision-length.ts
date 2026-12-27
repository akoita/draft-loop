import type { DraftArtifact } from "@draft-loop/schemas";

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
