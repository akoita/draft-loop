/**
 * What the career profile can do with its accomplishment ledger (#3526). A host without them shows
 * no ledger.
 */
import type { LedgerCorrectionInput, LedgerResult } from "./accomplishment-ledger-contract.js";
import type { LedgerContradictionsResult } from "./ledger-contradictions-contract.js";

export interface LedgerCapabilities {
  readonly getLedger: (workspaceId: string, profileId: string) => Promise<LedgerResult>;
  /** Queues a build of the newest reviewed profile version; counts as one model call. */
  readonly buildLedger: (workspaceId: string, profileId: string) => Promise<LedgerResult>;
  /** Queues a search for accomplishments the existing list misses; its entries stay. */
  readonly extendLedger: (workspaceId: string, profileId: string) => Promise<LedgerResult>;
  /** Saves the candidate's corrections as the next version; absent on a host without them. */
  readonly correctLedger?: (
    workspaceId: string,
    profileId: string,
    baseVersion: number,
    corrections: readonly LedgerCorrectionInput[],
  ) => Promise<LedgerResult>;
  /** Checks the list for contradictions with one model call; absent on a host without it. */
  readonly checkContradictions?: (
    workspaceId: string,
    profileId: string,
    /** Groups of entry ids already asked about: only new groups come back. */
    asked?: readonly (readonly string[])[],
    /** An entry id: only groups that hold this entry are looked for. */
    focus?: string,
  ) => Promise<LedgerContradictionsResult>;
}
