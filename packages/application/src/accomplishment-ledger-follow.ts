import type { AccomplishmentLedger } from "@draft-loop/schemas/accomplishment-ledger";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";
import {
  type AccomplishmentLedgerStore,
  AccomplishmentLedgerStoreError,
} from "@draft-loop/storage/accomplishment-ledgers";

import { carriedAccomplishmentLedger } from "./accomplishment-ledger-carry.js";
import { movedAccomplishmentLedger } from "./accomplishment-ledger-move.js";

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
 * The accomplishment list of a reviewed profile version, brought to it without a model call when
 * only an earlier version has one (#4062). A version that shares facts with the earlier one was
 * edited: the list follows it unless a fact an entry rests on was corrected or removed (#4060). A
 * version that shares none was read again: each entry moves to its role or project there.
 * Undefined when there is no list, or when it has to be built again.
 */
export async function followedAccomplishmentLedger(
  ports: FollowAccomplishmentLedgerPorts,
  after: CanonicalCandidateProfileVersionRecord,
): Promise<AccomplishmentLedger | undefined> {
  const { id, version } = after.profile;
  const existing = await ports.store.forProfileVersion(ports.workspaceId, id, version);
  if (existing !== undefined || after.profile.status !== "reviewed") return existing;
  const newest = await ports.store.newestForProfile(ports.workspaceId, id);
  if (newest === undefined || newest.profile.version > version) return undefined;
  const before = await ports.version(id, newest.profile.version);
  if (before === undefined) return undefined;
  const earlier = new Set<string>(before.profile.facts.map((fact) => fact.id));
  const edited = after.profile.facts.some((fact) => earlier.has(fact.id));
  const follow = edited ? carriedAccomplishmentLedger : movedAccomplishmentLedger;
  const followed = follow(newest, before, after, ports.now());
  if (followed === undefined) return undefined;
  try {
    await ports.store.insert(ports.workspaceId, followed);
  } catch (error) {
    // A review and a run can bring the list at the same time: the first one stands.
    if (error instanceof AccomplishmentLedgerStoreError && error.code === "duplicate_ledger") {
      return ports.store.forProfileVersion(ports.workspaceId, id, version);
    }
    throw error;
  }
  return followed;
}
