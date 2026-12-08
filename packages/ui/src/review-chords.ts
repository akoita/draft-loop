/** A review-gate action reached by an Alt chord. */
export type ReviewChord = "approve" | "revision" | "export" | "preview";

const chordsByCode: Readonly<Record<string, ReviewChord>> = {
  KeyA: "approve",
  KeyR: "revision",
  KeyE: "export",
  KeyP: "preview",
};

/**
 * The review gate's Alt chord in a key event, or null. It reads the physical key, because on a
 * Mac Option+A types "å" and `key` never says "a". Cmd chords are never ours: Cmd+A selects all,
 * Cmd+R reloads and Cmd+P prints. Ctrl+Alt is AltGr on Windows keyboards, which types characters.
 */
export function reviewChord(event: {
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly code: string;
}): ReviewChord | null {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  return chordsByCode[event.code] ?? null;
}
