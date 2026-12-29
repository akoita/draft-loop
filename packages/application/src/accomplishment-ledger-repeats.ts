import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";

import type { LedgerPlace } from "./accomplishment-ledger-places.js";
import { numbersOf } from "./cv-selection-presence-qualifiers.js";
import { statedWords } from "./stated-passages.js";

/*
 * Entries of one job or project that say again what another of its entries already says (#4026), found
 * without a model. A follow-up call is told what is listed and still rewords it: the repeats fill
 * the list and take the places a job requirement gives its candidates.
 */

/** The share of an entry's words another entry must hold to carry it. */
const repeatedShare = 0.7;

/** An entry with fewer words says too little to be compared by them. */
const minimumComparedWords = 3;

/** What an entry says: its action alone, and all its fields that state something. */
export interface SaidEntry {
  readonly action: string;
  readonly text: string;
}

interface ComparedText {
  readonly words: ReadonlySet<string>;
  readonly numbers: ReadonlySet<string>;
}

interface ComparedEntry {
  readonly wording: string;
  readonly action: ComparedText;
  readonly text: ComparedText;
}

const comparedText = (text: string): ComparedText => ({
  words: new Set(statedWords(text).filter((word) => word.length >= 4)),
  numbers: numbersOf(text),
});

const compared = ({ action, text }: SaidEntry): ComparedEntry => ({
  wording: statedWords(action).join(" "),
  action: comparedText(action),
  text: comparedText(text),
});

/** Whether `other` holds every number and most words of `said`. */
function holds(other: ComparedText, said: ComparedText): boolean {
  if ([...said.numbers].some((number) => !other.numbers.has(number))) return false;
  const held = [...said.words].filter((word) => other.words.has(word)).length;
  return held >= said.words.size * repeatedShare;
}

/**
 * Whether `other` already says what `said` does. The action is read on its own too: two pieces of
 * work may share a long outcome.
 */
const carries = (other: ComparedText, said: ComparedEntry): boolean =>
  said.action.words.size >= minimumComparedWords &&
  holds(other, said.action) &&
  holds(other, said.text);

/** Whether one of `listed`, each given as all its text, already says what `entry` says. */
export function repeatsListedEntry(entry: SaidEntry, listed: readonly string[]): boolean {
  const said = compared(entry);
  return listed.some((other) => carries(comparedText(other), said));
}

/** A ledger entry's subject and how well its result is proved. */
type RepeatableEntry = Pick<AccomplishmentLedgerEntry, "subjectId" | "strength"> & {
  readonly action: { readonly value: string };
};

const strengthRank = { "measured-outcome": 0, "stated-outcome": 1, "activity-only": 2 } as const;

/** Whether two actions are worded the same, whatever their case and punctuation. */
const sameWording = (left: ComparedEntry, right: ComparedEntry): boolean =>
  left.wording === right.wording && left.action.words.size >= minimumComparedWords;

/** Without the profile's facts, each subject is a job of its own. */
const ownPlace = (subjectId: string): LedgerPlace => ({ key: subjectId, job: true });

/**
 * The entries, in their order, without those a fuller entry of the same job or project carries
 * with a result at least as well proved. `placeOf` tells which subjects are one job. With it, an
 * entry under no job is also left out when another entry anywhere has the same wording: an entry
 * of one job never gives way to another job's, since both may have done the same work.
 */
export function withoutRepeatedEntries<Entry extends RepeatableEntry>(
  entries: readonly Entry[],
  textOf: (entry: Entry) => string,
  placeOf: (subjectId: string) => LedgerPlace = ownPlace,
): readonly Entry[] {
  // Jobs first, then the fullest, so an entry is only left out for one that says as much.
  const inOrder = entries
    .map((entry) => ({
      entry,
      place: placeOf(entry.subjectId),
      said: compared({ action: entry.action.value, text: textOf(entry) }),
    }))
    .sort(
      (left, right) =>
        Number(right.place.job) - Number(left.place.job) ||
        right.said.text.words.size - left.said.text.words.size,
    );
  const kept: typeof inOrder = [];
  for (const item of inOrder) {
    const repeated = kept.some(
      (other) =>
        strengthRank[other.entry.strength] <= strengthRank[item.entry.strength] &&
        ((other.place.key === item.place.key && carries(other.said.text, item.said)) ||
          (!item.place.job &&
            sameWording(other.said, item.said) &&
            holds(other.said.text, item.said.text))),
    );
    if (!repeated) kept.push(item);
  }
  const distinct = new Set(kept.map(({ entry }) => entry));
  return entries.filter((entry) => distinct.has(entry));
}
