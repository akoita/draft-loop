import { lineConcepts } from "@draft-loop/domain/line-concepts";
import { createContext } from "react";
import type { LedgerEntryView } from "./accomplishment-ledger-contract.js";
import type { CanonicalCandidateProfileFactResult } from "./bridge.js";
import { ledgerRoleGroups, ledgerYearSpan } from "./profile-ledger-model.js";

/**
 * The accomplishments behind a line (#3859): a review finding or a line of the CV quotes or
 * rewords what the list holds, and the person who reads "this is not accurate" needs the entries
 * it came from, not the whole list. What the two texts name finds them, whichever of French and
 * English each is written in, with no model call and no id carried through the review.
 */

/** The least part of what an entry's action says that the line must also say, job or not. */
const statedShare = 0.25;
/** The same part once the entry's job is weighed in. */
export const nearLedgerShare = 0.3;

/** The most entries one line opens: past that the match is too loose to help. */
export const maximumNearLedgerEntries = 8;

/** A proper name shared by the two texts says more than a common word. */
const nameWeight = 2;
/** An entry of the job the line is under needs less in common with it; one of another job, more. */
const sameJobFactor = 1.5;
const otherJobFactor = 0.6;

/** Where the line stands in the CV: narrows the match to the accomplishments of its job. */
export interface LedgerLinePlace {
  /** The header of the job the line is under, such as "Employer | Title | dates". */
  readonly jobHeader?: string | undefined;
  readonly facts: readonly CanonicalCandidateProfileFactResult[];
}

/** How each entry's job stands to the line's, by entry id; empty when the line names no job. */
function jobFactors(
  entries: readonly LedgerEntryView[],
  place: LedgerLinePlace | undefined,
): ReadonlyMap<string, number> {
  const factors = new Map<string, number>();
  if (place?.jobHeader === undefined) return factors;
  const span = ledgerYearSpan([place.jobHeader]);
  if (span === undefined) return factors;
  for (const group of ledgerRoleGroups(entries, place.facts)) {
    const held = ledgerYearSpan([group.title]);
    // A project or a certificate with no dates may belong to any job.
    if (held === undefined) continue;
    // Jobs that follow each other share the year one ends and the other starts.
    const together = Math.min(span.end, held.end) - Math.max(span.start, held.start);
    const oneYear = span.start === span.end || held.start === held.end;
    const same = together > 0 || (together === 0 && oneYear);
    for (const { id } of group.entries) factors.set(id, same ? sameJobFactor : otherJobFactor);
  }
  return factors;
}

/**
 * Ids of the entries that say part of what the line says, closest first. A word few entries hold
 * counts more than one most of them hold, and an entry needs two shared words at least, so one
 * common word never matches.
 */
export function ledgerEntriesNear(
  entries: readonly LedgerEntryView[],
  line: string,
  place?: LedgerLinePlace,
): readonly string[] {
  const said = lineConcepts(line);
  if (said.all.size < 2) return [];
  const read = entries.map((entry) => lineConcepts(entry.action.value));
  const holders = new Map<string, number>();
  for (const { all } of read)
    for (const concept of all) holders.set(concept, (holders.get(concept) ?? 0) + 1);
  const factors = jobFactors(entries, place);
  return entries
    .flatMap((entry, index) => {
      const { all, names } = read[index] ?? { all: new Set<string>(), names: new Set<string>() };
      let total = 0;
      let common = 0;
      let shared = 0;
      for (const concept of all) {
        const named = names.has(concept);
        const weight =
          Math.log(1 + entries.length / (holders.get(concept) ?? 1)) * (named ? nameWeight : 1);
        total += weight;
        if (!said.all.has(concept)) continue;
        common += weight;
        shared += 1;
      }
      const stated = total === 0 ? 0 : common / total;
      const share = stated * (factors.get(entry.id) ?? 1);
      return shared >= 2 && stated >= statedShare && share >= nearLedgerShare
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
