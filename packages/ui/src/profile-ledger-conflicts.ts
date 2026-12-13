import type { LedgerEntryView, LedgerPart } from "./accomplishment-ledger-contract.js";

/**
 * Accomplishments of one role that describe (#3839) the same work and disagree on the candidate's part.
 * The list is built one source at a time, so the same work can be listed twice, once as owned and
 * once as contributed, and a CV then states whichever the writer picks. Finding them takes no
 * model call: wording overlap groups the entries, and the group is a question for the person when
 * its parts differ. Only they know which is true.
 */

/** Share of the shorter entry's words the other must hold for both to describe the same work. */
export const sameWorkWordShare = 0.6;

export interface LedgerPartConflict {
  /** The entries that disagree, in list order; never one marked wrong. */
  readonly entries: readonly LedgerEntryView[];
}

/** Words of at least four letters after the verb, without accents, case or figures. */
function workWords(action: string): Set<string> {
  return new Set(
    action
      .normalize("NFD")
      .replace(/\p{M}+/gu, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .split(" ")
      .slice(1)
      .filter((word) => word.length >= 4 && !/\d/u.test(word)),
  );
}

function sameWork(a: Set<string>, b: Set<string>): boolean {
  const smaller = Math.min(a.size, b.size);
  if (smaller < 2) return false;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / smaller >= sameWorkWordShare;
}

/**
 * The open questions of a ledger. An entry marked wrong is settled and never counts, and a group
 * whose every part is in the candidate's own words is answered: they said how each one went.
 */
export function ledgerPartConflicts(
  entries: readonly LedgerEntryView[],
): readonly LedgerPartConflict[] {
  const groups: { subjectId: string; members: LedgerEntryView[]; words: Set<string>[] }[] = [];
  for (const entry of entries) {
    if (entry.review?.wrong === true) continue;
    const entryWords = workWords(entry.action.value);
    const group = groups.find(
      ({ subjectId, words }) =>
        subjectId === entry.subjectId && words.some((set) => sameWork(set, entryWords)),
    );
    if (group === undefined) {
      groups.push({ subjectId: entry.subjectId, members: [entry], words: [entryWords] });
    } else {
      group.members.push(entry);
      group.words.push(entryWords);
    }
  }
  return groups.flatMap(({ members }) => {
    const parts = new Set<LedgerPart>(members.map(({ part }) => part.value));
    const answered = members.every(({ part }) => part.stated === true);
    return parts.size < 2 || answered ? [] : [{ entries: members }];
  });
}
