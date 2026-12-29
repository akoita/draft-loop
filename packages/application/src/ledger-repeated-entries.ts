import type {
  AccomplishmentLedger,
  AccomplishmentLedgerEntry,
} from "@draft-loop/schemas/accomplishment-ledger";

import { ledgerPlaces, type PlacingFact } from "./accomplishment-ledger-places.js";
import { withoutRepeatedEntries } from "./accomplishment-ledger-repeats.js";
import { ledgerEntryText, ledgerEntryUsableOnCv } from "./ledger-requirement-match.js";

/** True when the candidate corrected the entry in their own words, marked it or limited it. */
function touchedByCandidate(entry: AccomplishmentLedgerEntry): boolean {
  if (entry.review !== undefined) return true;
  const fields = [entry.action, entry.part, entry.scale, entry.outcome, entry.consequence];
  return [...fields, ...entry.skills].some((field) => field?.basis === "stated");
}

/**
 * The entries a run leaves out because a fuller entry of the same job or project says the same
 * (#4058), so a screen can show each accomplishment once. An entry the candidate touched is never
 * one of them: what they changed stays in sight. When the fuller entry is marked wrong, the other
 * wording counts on its own again, here as in a run. `facts` are the profile's: they tell which
 * roles are one job.
 */
export function repeatedLedgerEntryIds(
  ledger: Pick<AccomplishmentLedger, "entries">,
  facts: readonly PlacingFact[] = [],
): readonly string[] {
  const usable = ledger.entries.filter(ledgerEntryUsableOnCv);
  const distinct = new Set(
    withoutRepeatedEntries(
      usable,
      ledgerEntryText,
      facts.length === 0 ? undefined : ledgerPlaces(facts),
    ),
  );
  return usable
    .filter((entry) => !distinct.has(entry) && !touchedByCandidate(entry))
    .map(({ id }) => id);
}
