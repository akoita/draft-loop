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

/** A stated achievement counts however short it is; a short project fact only names something. */
function statementsOf({ category, value }: ListedFactInput): readonly string[] {
  const passages = statedPassages(value);
  if (passages.length > 0 || category !== "achievement") return passages;
  return significant(value).size < minimumShortWords ? [] : [value];
}
const minimumShortWords = 3;

const significant = (text: string) => new Set(statedWords(text).filter((word) => word.length >= 4));

/** Says whether some statement of a fact is carried by no entry, for a growing set of entries. */
export interface UnlistedFactCheck {
  readonly isUnlisted: (fact: ListedFactInput) => boolean;
  /** Counts one more entry, given as all its text. */
  readonly list: (entry: string) => void;
}

/**
 * Checks facts against `entries`, each given as all its text. A fact too short to state work,
 * such as a project's name, is never unlisted.
 */
export function unlistedFactCheck(entries: readonly string[]): UnlistedFactCheck {
  const listed = entries.map(significant);
  return {
    isUnlisted: (fact) =>
      workCategories.has(fact.category) &&
      statementsOf(fact).some((statement) => {
        const words = [...significant(statement)];
        return !listed.some(
          (entry) => words.filter((word) => entry.has(word)).length >= words.length * carriedShare,
        );
      }),
    list: (entry) => {
      listed.push(significant(entry));
    },
  };
}

/** One fact against `entries`; see `unlistedFactCheck`. */
export const isUnlistedFact = (fact: ListedFactInput, entries: readonly string[]): boolean =>
  unlistedFactCheck(entries).isUnlisted(fact);
