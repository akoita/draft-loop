import type { AccomplishmentLedger } from "@draft-loop/schemas/accomplishment-ledger";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";
import {
  type AccomplishmentLedgerStore,
  AccomplishmentLedgerStoreError,
} from "@draft-loop/storage/accomplishment-ledgers";

import { ledgerFromFacts } from "./accomplishment-ledger-from-facts.js";

export interface FollowAccomplishmentLedgerPorts {
  readonly workspaceId: string;
  readonly store: Pick<
    AccomplishmentLedgerStore,
    "forProfileVersion" | "newestForProfile" | "insert"
  >;
  /** The profile version a list was built from. */
  readonly version: (
    profileId: string,
    version: number,
  ) => Promise<CanonicalCandidateProfileVersionRecord | undefined>;
  readonly now: () => string;
}

/**
 * The accomplishment list of a reviewed profile version, brought up to date with no model call:
 * what an earlier list holds and is still true, and every fact that states work it lacks. The
 * stored list of a version that is not reviewed. Undefined when the profile states no work.
 */
export async function followedAccomplishmentLedger(
  ports: FollowAccomplishmentLedgerPorts,
  after: CanonicalCandidateProfileVersionRecord,
): Promise<AccomplishmentLedger | undefined> {
  const { id, version } = after.profile;
  const own = await ports.store.forProfileVersion(ports.workspaceId, id, version);
  if (after.profile.status !== "reviewed") return own;
  const ledger = own ?? (await ports.store.newestForProfile(ports.workspaceId, id));
  if (ledger !== undefined && ledger.profile.version > version) return undefined;
  const from =
    own === undefined && ledger !== undefined
      ? await ports.version(id, ledger.profile.version)
      : after;
  if (from === undefined) return undefined;
  const next = ledgerFromFacts({
    after,
    ...(ledger === undefined ? {} : { earlier: { ledger, profile: from } }),
    createdAt: ports.now(),
  });
  if (next === undefined || next === own) return next;
  try {
    await ports.store.insert(ports.workspaceId, next);
  } catch (error) {
    // A review and a run can bring the list at the same time: the first one stands.
    if (error instanceof AccomplishmentLedgerStoreError && error.code === "duplicate_ledger") {
      return ports.store.forProfileVersion(ports.workspaceId, id, version);
    }
    throw error;
  }
  return next;
}
