import { createContext } from "react";
import type { LedgerEntryView } from "./accomplishment-ledger-contract.js";

/**
 * The accomplishments behind a line (#3859): a review finding or a line of the CV quotes or
 * rewords what the list holds, and the person who reads "this is not accurate" needs the entries
 * it came from, not the whole list. Wording overlap finds them with no model call and no id
 * carried through the review.
 */

/** Share of the shorter text's words both must hold for the entry to count as behind the line. */
export const nearLedgerWordShare = 0.5;

/** The most entries one line opens: past that the match is too loose to help. */
export const maximumNearLedgerEntries = 8;

/** Words of at least four letters, without accents, case or figures. */
function words(text: string): Set<string> {
  return new Set(
    text
      .normalize("NFD")
      .replace(/\p{M}+/gu, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .split(" ")
      .filter((word) => word.length >= 4 && !/\d/u.test(word)),
  );
}

/**
 * Ids of the entries whose action and the line share the carried part of their words, closest
 * first. An entry needs two shared words at least, so one common word never matches.
 */
export function ledgerEntriesNear(
  entries: readonly LedgerEntryView[],
  line: string,
): readonly string[] {
  const lineWords = words(line);
  if (lineWords.size < 2) return [];
  return entries
    .flatMap((entry, index) => {
      const entryWords = words(entry.action.value);
      let shared = 0;
      for (const word of entryWords) if (lineWords.has(word)) shared += 1;
      // Against the shorter of the two, so a long entry still answers a short line.
      const smaller = Math.min(entryWords.size, lineWords.size);
      const share = smaller === 0 ? 0 : shared / smaller;
      return shared >= 2 && share >= nearLedgerWordShare
        ? [{ id: entry.id, share, shared, index }]
        : [];
    })
    .sort((a, b) => b.share - a.share || b.shared - a.shared || a.index - b.index)
    .slice(0, maximumNearLedgerEntries)
    .map(({ id }) => id);
}

/** Findings whose message itself describes an accomplishment, with no quote and no claim. */
const accomplishmentFindingCodes: ReadonlySet<string> = new Set([
  "coverage-omitted-accomplishment",
]);

/**
 * The line a finding stands for, or null when the finding is not about an accomplishment (#3867):
 * a missing section or a format rule has no entry behind it. A finding about a selected
 * accomplishment quotes it in the list's own words, and that quote finds it exactly; otherwise the
 * CV claim the finding is about is the line, and the message of a left-out accomplishment.
 */
export function findingAccomplishmentLine(
  finding: { readonly code: string; readonly message: string },
  claimText?: string,
): string | null {
  const quoted = /"([^"]{20,})"/u.exec(finding.message)?.[1];
  const line =
    quoted ?? claimText ?? (accomplishmentFindingCodes.has(finding.code) ? finding.message : null);
  return line === null || line.trim() === "" ? null : line.trim();
}

/** The line whose accomplishments the list shows alone, and how to show the whole list again. */
export interface LedgerNearLine {
  readonly text: string;
  readonly clear: () => void;
}

/** Set by the host around the career profile when a review line asked for its accomplishments. */
export const LedgerNearContext = createContext<LedgerNearLine | null>(null);
