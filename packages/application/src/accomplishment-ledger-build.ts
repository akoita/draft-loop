import type { CanonicalCandidateProfileProvenanceReference } from "@draft-loop/schemas";
import {
  type AccomplishmentLedger,
  maximumAccomplishmentLedgerEntries,
} from "@draft-loop/schemas/accomplishment-ledger";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";
import {
  type AccomplishmentLedgerStore,
  AccomplishmentLedgerStoreError,
} from "@draft-loop/storage/accomplishment-ledgers";

import {
  type AccomplishmentLedgerBuildPlan,
  type AccomplishmentLedgerDerivationNotes,
  type AccomplishmentLedgerExtractionPort,
  type AccomplishmentLedgerSource,
  deriveAccomplishmentLedger,
} from "./accomplishment-ledger-derivation.js";
import { followedAccomplishmentLedger } from "./accomplishment-ledger-follow.js";
import { ledgerHasRoom } from "./accomplishment-ledger-room.js";
import { CliUserError } from "./cli-user-error.js";

/**
 * Builds and stores the accomplishment ledger of a profile's newest reviewed version (#3518). A
 * version that already has a ledger gets it back without a model call, so a repeated request,
 * a retried job or two racing jobs cost one build. Only the source versions the profile cites
 * are sent, as the caller read them: with withheld text already taken out.
 */

export const accomplishmentLedgerProfileNotReviewedMessage =
  "Review your career profile before building its accomplishment ledger.";
export const accomplishmentLedgerStorageUnavailableMessage =
  "This workspace cannot keep an accomplishment ledger.";

export interface BuildAccomplishmentLedgerCommand {
  readonly root: string;
  readonly profileId: string;
  readonly allowProviderData: boolean;
  /**
   * Extends the profile version's ledger when it has one: its long subjects are asked for what
   * they miss, and the result is stored as a version that corrects it (#3710).
   */
  readonly extend?: boolean;
  /** Stops the build before its next provider call; nothing is stored. */
  readonly signal?: AbortSignal;
  /** Told the build's size before its first call (#3626). */
  readonly onPlan?: (plan: AccomplishmentLedgerBuildPlan) => void;
}

export interface AccomplishmentLedgerBuildResult {
  readonly ledger: AccomplishmentLedger;
  /** False when the profile version already had this ledger and no model was called. */
  readonly built: boolean;
  readonly notes?: AccomplishmentLedgerDerivationNotes;
}

export interface AccomplishmentLedgerBuildPorts {
  readonly workspaceId: string;
  readonly profileId: string;
  readonly versions: () => Promise<readonly CanonicalCandidateProfileVersionRecord[]>;
  readonly store: AccomplishmentLedgerStore;
  /** The selected source versions as derivation would send them, withheld text taken out. */
  readonly readSources: () => Promise<readonly AccomplishmentLedgerSource[]>;
  readonly extractor: AccomplishmentLedgerExtractionPort;
  readonly now: () => string;
  /** Extend the version's ledger instead of returning it (#3710). */
  readonly extend?: boolean;
  readonly signal?: AbortSignal;
  readonly onPlan?: (plan: AccomplishmentLedgerBuildPlan) => void;
}

const referenceKey = (reference: CanonicalCandidateProfileProvenanceReference) =>
  JSON.stringify([
    reference.storeId,
    reference.knowledgeBaseId,
    reference.sourceId,
    reference.versionId,
  ]);

/** The newest reviewed version of the profile, whatever drafts came after it. */
export function newestReviewedProfile(
  versions: readonly CanonicalCandidateProfileVersionRecord[],
  profileId: string,
): CanonicalCandidateProfileVersionRecord | undefined {
  return versions
    .filter(({ profile }) => profile.id === profileId && profile.status === "reviewed")
    .sort((left, right) => right.profile.version - left.profile.version)[0];
}

export async function buildAccomplishmentLedger(
  ports: AccomplishmentLedgerBuildPorts,
): Promise<AccomplishmentLedgerBuildResult> {
  const record = newestReviewedProfile(await ports.versions(), ports.profileId);
  if (record === undefined) throw new CliUserError(accomplishmentLedgerProfileNotReviewedMessage);
  const { profile } = record;
  const own = await ports.store.forProfileVersion(ports.workspaceId, profile.id, profile.version);
  if (own !== undefined && ports.extend !== true) return { ledger: own, built: false };
  // An earlier version's list comes along first (#4062): the calls then only ask for what it
  // misses, and a build that stops early leaves that list in place.
  const versionNumbered = async (_id: string, version: number) =>
    (await ports.versions()).find(
      (candidate) => candidate.profile.id === profile.id && candidate.profile.version === version,
    );
  const existing =
    own ?? (await followedAccomplishmentLedger({ ...ports, version: versionNumbered }, record));
  // A full ledger has no room for what the calls would find, so none is made (#3724).
  if (
    existing !== undefined &&
    !ledgerHasRoom(existing.entries.length, maximumAccomplishmentLedgerEntries)
  ) {
    return { ledger: existing, built: own === undefined };
  }

  const cited = new Set(
    profile.facts.flatMap((fact) => fact.provenance.map((reference) => referenceKey(reference))),
  );
  const sources = (await ports.readSources()).filter(({ reference }) =>
    cited.has(referenceKey(reference)),
  );
  const previous = await ports.store.newestForProfile(ports.workspaceId, profile.id);
  const { ledger, notes } = await deriveAccomplishmentLedger(
    {
      operationId: `ledger-${profile.id}-${profile.version}`,
      ledgerId: `ledger-${profile.id}`,
      version: (previous?.version ?? 0) + 1,
      createdAt: ports.now(),
      profile: {
        id: profile.id,
        version: profile.version,
        checksum: record.checksum,
        facts: profile.facts,
      },
      sources,
      ...(existing === undefined ? {} : { extend: existing }),
      ...(ports.signal === undefined ? {} : { signal: ports.signal }),
      ...(ports.onPlan === undefined ? {} : { onPlan: ports.onPlan }),
    },
    ports.extractor,
  );
  // An extension that found nothing new is not a version worth keeping.
  if (existing !== undefined && ledger.entries.length === existing.entries.length) {
    return { ledger: existing, built: own === undefined, notes };
  }
  try {
    await ports.store.insert(ports.workspaceId, ledger);
  } catch (error) {
    // Another build of the same version won the race: its ledger stands.
    if (error instanceof AccomplishmentLedgerStoreError && error.code === "duplicate_ledger") {
      const stored = await ports.store.forProfileVersion(
        ports.workspaceId,
        profile.id,
        profile.version,
      );
      if (stored !== undefined) return { ledger: stored, built: false };
    }
    throw error;
  }
  return { ledger, built: true, notes };
}

export type { AccomplishmentLedgerBuildPlan };
