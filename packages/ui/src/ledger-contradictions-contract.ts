/**
 * What a check of the accomplishment list for contradictions answers (#3843): groups of entries
 * that describe the same work and disagree, each with one question for the candidate.
 */

export const ledgerContradictionKinds = ["part", "figure", "date", "extent"] as const;
export type LedgerContradictionKind = (typeof ledgerContradictionKinds)[number];

export interface LedgerContradictionView {
  readonly entryIds: readonly string[];
  readonly kinds: readonly LedgerContradictionKind[];
  readonly question: string;
}

export interface LedgerContradictionsResult {
  readonly workspaceId: string;
  readonly profileId: string;
  /** The ledger version that was checked. */
  readonly ledgerVersion: number;
  readonly checkedEntries: number;
  readonly contradictions: readonly LedgerContradictionView[];
}
