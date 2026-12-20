/*
 * A line the app adds is written in the words of the career profile, and a profile can narrate
 * the candidate: "reported to his manager". A CV speaks in the candidate's implied voice, so the
 * checks flag such a line as a copied career note. The possessive is the common case and has a
 * safe rewrite: "his manager" becomes "the manager". Nothing else is reworded: a subject pronoun
 * needs a new sentence, which is the person's or the writer's to write.
 */

/** "her" right before these is an object ("told her to"), not a possessive. */
const afterObjectHer = /^(?:to|with|on|in|for|and|at|by|from|about|that|as|or|but)$/iu;

const possessive = /(?<![\p{L}\p{N}])([Hh]is|[Hh]er)\s+([\p{L}][\p{L}'-]*)/gu;

/** The line with the candidate's third-person possessives replaced by "the"; English only. */
export function inCvVoice(text: string, language: string | undefined): string {
  if (language?.trim().toLowerCase().split("-")[0] !== "en") return text;
  return text.replace(possessive, (whole, pronoun: string, next: string) => {
    if (pronoun.toLowerCase() === "her" && afterObjectHer.test(next)) return whole;
    return `${pronoun[0] === "H" ? "The" : "the"} ${next}`;
  });
}
