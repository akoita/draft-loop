import type { LedgerEntryView } from "./accomplishment-ledger-contract.js";
import type { LedgerRoleGroup } from "./profile-ledger-model.js";

/** The list gets a search box from this many accomplishments (#3837): a short list is read whole. */
export const ledgerSearchMinimumEntries = 8;

/** Lower case without accents, so "etude" finds "Étude". */
function folded(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();
}

function entryText(entry: LedgerEntryView): string {
  return [entry.action, entry.scale, entry.outcome, entry.consequence, ...entry.skills]
    .map((field) => field?.value ?? "")
    .join(" ");
}

/**
 * The role groups narrowed to a search (#3837): an entry stays when its text and its role's title
 * together hold every word typed, in any order. An empty search keeps everything; a role with no
 * match is left out.
 */
export function searchLedgerGroups(
  groups: readonly LedgerRoleGroup[],
  query: string,
): readonly LedgerRoleGroup[] {
  const words = folded(query)
    .split(/\s+/u)
    .filter((word) => word !== "");
  if (words.length === 0) return groups;
  return groups.flatMap((group) => {
    const title = folded(group.title);
    const entries = group.entries.filter((entry) => {
      const text = `${title} ${folded(entryText(entry))}`;
      return words.every((word) => text.includes(word));
    });
    return entries.length === 0 ? [] : [{ ...group, entries }];
  });
}
