import {
  type AccomplishmentLedger,
  accomplishmentLedgerSchema,
} from "@draft-loop/schemas/accomplishment-ledger";

/**
 * One tenant's accomplishment ledgers (#3517): each ledger version built from one reviewed
 * profile version. This module holds the port, its errors and an in-memory implementation for
 * tests and single-process stacks; Postgres implements it too. A stored version never changes:
 * a new profile version gets a new ledger version. Errors carry codes only, never ledger content.
 */

export type AccomplishmentLedgerStoreErrorCode =
  /** The ledger version exists, or the profile version already has a ledger. */
  "duplicate_ledger" | "invalid_ledger";

export class AccomplishmentLedgerStoreError extends Error {
  readonly code: AccomplishmentLedgerStoreErrorCode;

  constructor(code: AccomplishmentLedgerStoreErrorCode, message: string) {
    super(message);
    this.name = "AccomplishmentLedgerStoreError";
    this.code = code;
  }
}

export interface AccomplishmentLedgerStore {
  /**
   * Stores a new ledger version. Refuses a taken version, and a second built version (one with no
   * parent) of a profile version; corrected versions of it are kept.
   */
  insert(workspaceId: string, ledger: AccomplishmentLedger): Promise<void>;
  get(
    workspaceId: string,
    ledgerId: string,
    version: number,
  ): Promise<AccomplishmentLedger | undefined>;
  /** The newest version, corrections included, of the ledger of one profile version. */
  forProfileVersion(
    workspaceId: string,
    profileId: string,
    profileVersion: number,
  ): Promise<AccomplishmentLedger | undefined>;
  /** The newest version of the ledger of the profile's newest version that has one. */
  newestForProfile(
    workspaceId: string,
    profileId: string,
  ): Promise<AccomplishmentLedger | undefined>;
}

/** Parses a ledger before it is stored or after it is read, so a store never holds a bad one. */
export function requireAccomplishmentLedger(value: unknown): AccomplishmentLedger {
  const parsed = accomplishmentLedgerSchema.safeParse(value);
  if (!parsed.success) {
    throw new AccomplishmentLedgerStoreError("invalid_ledger", "The ledger is invalid.");
  }
  return parsed.data;
}

/**
 * A ledger is stale once its profile has a newer version: it no longer describes the profile a
 * run reads, so a run should not select from it until the ledger is built again.
 */
export function accomplishmentLedgerIsStale(
  ledger: Pick<AccomplishmentLedger, "profile">,
  newestProfileVersion: number,
): boolean {
  return ledger.profile.version < newestProfileVersion;
}

export const duplicateAccomplishmentLedger = () =>
  new AccomplishmentLedgerStoreError(
    "duplicate_ledger",
    "The ledger version or the profile version's ledger already exists.",
  );

/** An in-memory store for one tenant. */
export function createMemoryAccomplishmentLedgerStore(): AccomplishmentLedgerStore {
  const ledgers: { workspaceId: string; ledger: AccomplishmentLedger }[] = [];
  const ofWorkspace = (workspaceId: string) =>
    ledgers.filter((stored) => stored.workspaceId === workspaceId).map(({ ledger }) => ledger);

  return {
    insert: async (workspaceId, input) => {
      const ledger = requireAccomplishmentLedger(input);
      const taken = ofWorkspace(workspaceId).some(
        (stored) =>
          (stored.id === ledger.id && stored.version === ledger.version) ||
          (stored.profile.id === ledger.profile.id &&
            stored.profile.version === ledger.profile.version &&
            stored.parentVersion === undefined &&
            ledger.parentVersion === undefined),
      );
      if (taken) throw duplicateAccomplishmentLedger();
      ledgers.push({ workspaceId, ledger: structuredClone(ledger) });
    },
    get: async (workspaceId, ledgerId, version) =>
      ofWorkspace(workspaceId).find(
        (ledger) => ledger.id === ledgerId && ledger.version === version,
      ),
    forProfileVersion: async (workspaceId, profileId, profileVersion) =>
      ofWorkspace(workspaceId)
        .filter(
          (ledger) => ledger.profile.id === profileId && ledger.profile.version === profileVersion,
        )
        .sort((left, right) => right.version - left.version)[0],
    newestForProfile: async (workspaceId, profileId) =>
      ofWorkspace(workspaceId)
        .filter((ledger) => ledger.profile.id === profileId)
        .sort(
          (left, right) =>
            right.profile.version - left.profile.version || right.version - left.version,
        )[0],
  };
}
