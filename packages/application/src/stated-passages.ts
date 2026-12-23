/*
 * The sentences of a career text that can state something: what the profile and the accomplishment
 * list are checked against for what they left out (#4022). Headings, table rules, links and short
 * labels are left out.
 */

const minimumPassageCharacters = 40;
const minimumPassageWords = 6;

/** A text's words without case, accents, markup or punctuation. */
export function statedWords(text: string): readonly string[] {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "");
}

/** Each sentence that says enough to be an entry, in order, as an exact substring of the text. */
export function statedPassages(text: string): readonly string[] {
  return text
    .split("\n")
    .filter((line) => !/^\s*#{1,6}\s/u.test(line))
    .flatMap((line) => line.split(/(?<=[.!?;])\s+/u))
    .map((passage) => passage.replace(/^\s*(?:[-*•+]|\d+[.)])\s+/u, "").trim())
    .filter(
      (passage) =>
        passage.length >= minimumPassageCharacters &&
        statedWords(passage.replace(/https?:\/\/\S+/gu, " ")).length >= minimumPassageWords,
    );
}
