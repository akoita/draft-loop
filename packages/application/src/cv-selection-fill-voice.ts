/*
 * A line the app adds is written in the words of the career profile, and a profile can narrate
 * the candidate: "reported to his manager". A CV speaks in the candidate's implied voice, so the
 * checks flag such a line as a copied career note. The possessive is the common case and has a
 * safe rewrite: "his manager" becomes "the manager". A later clause that opens with "he" or "she"
 * is left out (#4099): dropping only the pronoun could credit the candidate with what someone else
 * did. A line that opens with the pronoun stays as it is, for the person or the writer to reword.
 */

/** "her" right before these is an object ("told her to"), not a possessive. */
const afterObjectHer = /^(?:to|with|on|in|for|and|at|by|from|about|that|as|or|but)$/iu;

const possessive = /(?<![\p{L}\p{N}])([Hh]is|[Hh]er)\s+([\p{L}][\p{L}'-]*)/gu;

const isEnglish = (language: string | undefined) =>
  language?.trim().toLowerCase().split("-")[0] === "en";

/** "earned him the contract": the person who earned it is the candidate the line is about (#4108). */
const earnedForCandidate = /\b(earned|won)\s+(?:him|her)\s+(?=(?:the|an?)\s)/giu;

/** The line with the candidate's third-person possessives replaced by "the"; English only. */
export function withoutCandidatePossessives(text: string, language: string | undefined): string {
  if (!isEnglish(language)) return text;
  return text.replace(possessive, (whole, pronoun: string, next: string) => {
    if (pronoun.toLowerCase() === "her" && afterObjectHer.test(next)) return whole;
    return `${pronoun[0] === "H" ? "The" : "the"} ${next}`;
  });
}

/** The fewest words a line keeps when its narrated clauses go; a shorter one stays whole. */
const minimumWordsKept = 4;

function withoutNarratedClauses(text: string): string {
  const clauses = text.split(/(?<=[;.])\s+/u);
  const kept = clauses.filter((clause, index) => index === 0 || !/^(?:he|she)\s/iu.test(clause));
  if (kept.length === clauses.length) return text;
  const line = kept.join(" ").replace(/;$/u, "");
  return line.split(/\s+/u).length < minimumWordsKept ? text : line;
}

/** A line of the profile's words as a CV says it; English only. */
export function inCvVoice(text: string, language: string | undefined): string {
  if (!isEnglish(language)) return text;
  const line = withoutNarratedClauses(text).replace(earnedForCandidate, "$1 ");
  return withoutCandidatePossessives(line, language);
}
