import type { CandidateKnowledgeLexicalChunkInput } from "@draft-loop/schemas";

import { lineIndexAt, locatedSource } from "./profile-fact-evidence.js";

/**
 * Finds the words of held-back facts in a source, whichever version of the profile quoted them. A
 * file added or replaced after the profile was read is not cited by any fact yet, but it often
 * repeats what an earlier one said. Case and spacing do not count; other wording is not matched.
 */

export interface LineRange {
  readonly first: number;
  readonly last: number;
}

export interface HeldBackQuote {
  readonly text: string;
  /** The quote was read from another version of this same file. */
  readonly sameSource: boolean;
}

/** In another file a shorter quote, such as one word, could match unrelated text. */
const minimumWordsInAnotherSource = 4;

interface FoldedText {
  readonly text: string;
  /** The offset in the original text of each folded character. */
  readonly offsets: readonly number[];
}

/** The text in lower case with each run of white space as one space. */
function folded(text: string): FoldedText {
  let result = "";
  const offsets: number[] = [];
  let offset = 0;
  for (const character of text) {
    const space = /\s/u.test(character);
    if (!space || (result !== "" && !result.endsWith(" "))) {
      const lower = space ? " " : character.toLowerCase();
      result += lower;
      for (let index = 0; index < lower.length; index += 1) offsets.push(offset);
    }
    offset += character.length;
  }
  return { text: result, offsets };
}

/** The lines of one source that hold a held-back quote, every place it occurs. */
export function heldBackPassages(
  chunks: readonly CandidateKnowledgeLexicalChunkInput[],
  quotes: readonly HeldBackQuote[],
): readonly LineRange[] {
  const wanted = new Set(
    quotes.flatMap(({ text, sameSource }) => {
      const quote = folded(text).text.trim();
      const long = quote.split(" ").length >= minimumWordsInAnotherSource;
      return quote !== "" && (sameSource || long) ? [quote] : [];
    }),
  );
  if (wanted.size === 0) return [];
  const source = locatedSource(chunks);
  const searched = folded(source.text);
  const lineAt = (index: number) =>
    lineIndexAt(source.lineOffsets, searched.offsets[index] ?? 0) + 1;
  const ranges: LineRange[] = [];
  for (const quote of wanted) {
    for (
      let start = searched.text.indexOf(quote);
      start >= 0;
      start = searched.text.indexOf(quote, start + quote.length)
    ) {
      ranges.push({ first: lineAt(start), last: lineAt(start + quote.length - 1) });
    }
  }
  return ranges;
}
