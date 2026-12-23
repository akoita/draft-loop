import { statedPassages, statedWords } from "./stated-passages.js";

/*
 * The profile facts the accomplishment list does not carry yet (#4023), found without a model: a
 * stated achievement whose words no entry holds is either missing from the list or lost the
 * detail that made it distinct. A subject's follow-up call is given their numbers.
 */

/** The part of a profile fact this check reads. */
export interface ListedFactInput {
  readonly category: string;
  readonly field: string;
  readonly value: string;
}

/** The share of a statement's words one entry must hold for the entry to carry it. */
const carriedShare = 0.5;

/** Only these facts state work; the others place it or name it. */
const workCategories: ReadonlySet<string> = new Set(["achievement", "project"]);

const significant = (text: string) => new Set(statedWords(text).filter((word) => word.length >= 4));

/**
 * Whether some statement of the fact is carried by none of `entries`, each given as all its
 * text. A fact too short to state work, such as a project's name, is never unlisted.
 */
export function isUnlistedFact(fact: ListedFactInput, entries: readonly string[]): boolean {
  if (!workCategories.has(fact.category)) return false;
  const listed = entries.map(significant);
  return statedPassages(fact.value).some((statement) => {
    const words = [...significant(statement)];
    return !listed.some(
      (entry) => words.filter((word) => entry.has(word)).length >= words.length * carriedShare,
    );
  });
}
