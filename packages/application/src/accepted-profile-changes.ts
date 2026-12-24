import { resolve } from "node:path";

import type { CandidateKnowledgeSelectionSnapshot } from "@draft-loop/domain";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";

import {
  type CanonicalCandidateProfilePatch,
  createCanonicalCandidateProfilePersistenceService,
} from "./candidate-profile-persistence.js";
import { CliUserError } from "./cli-user-error.js";
import { readWorkspace, validateConfiguredKnowledgeSelection } from "./local.js";
import { storageFactory } from "./local-storage-factory.js";

/** One source version, by the ids a profile's evidence selection records it with. */
export interface ProfileSourceReference {
  readonly storeId: string;
  readonly knowledgeBaseId: string;
  readonly sourceId: string;
  readonly versionId: string;
}

export interface SaveAcceptedProfileChangesCommand {
  readonly root: string;
  readonly profileId: string;
  readonly expectedVersion: number;
  readonly patch: CanonicalCandidateProfilePatch;
  /** Sources holding what was said, which the profile's evidence selection takes in. */
  readonly statements: readonly ProfileSourceReference[];
  /** Whether the version the changes were accepted on was reviewed, so this one is too. */
  readonly reviewed: boolean;
}

const sourceKey = (reference: ProfileSourceReference) =>
  JSON.stringify([
    reference.storeId,
    reference.knowledgeBaseId,
    reference.sourceId,
    reference.versionId,
  ]);

/**
 * The profile's evidence selection with the named sources added, as the career evidence holds
 * them now. The sources it already had stay exactly as they were recorded, so evidence that
 * changed since the profile was read still shows as an available update.
 */
export function selectionWithStatements(
  recorded: CandidateKnowledgeSelectionSnapshot,
  current: CandidateKnowledgeSelectionSnapshot,
  statements: readonly ProfileSourceReference[],
): CandidateKnowledgeSelectionSnapshot {
  const wanted = new Set(statements.map(sourceKey));
  const base = ({ storeId, knowledgeBaseId }: { storeId: string; knowledgeBaseId: string }) =>
    JSON.stringify([storeId, knowledgeBaseId]);
  const entries = new Map(recorded.entries.map((entry) => [base(entry), entry]));
  let added = false;
  for (const entry of current.entries) {
    const held = entries.get(base(entry));
    const known = new Set(held?.sources.map(({ sourceId }) => sourceId));
    const missing = entry.sources.filter(
      (source) => !known.has(source.sourceId) && wanted.has(sourceKey({ ...entry, ...source })),
    );
    if (missing.length === 0) continue;
    entries.set(base(entry), { ...entry, sources: [...(held?.sources ?? []), ...missing] });
    added = true;
  }
  if (!added) return recorded;
  return { ...recorded, capturedAt: current.capturedAt, entries: [...entries.values()] };
}

/**
 * Saves the changes a person accepted one by one as a new profile version (#4060). The version's
 * evidence selection takes in the statements the changed facts cite, since a profile only cites
 * sources of its selection. A reviewed profile stays reviewed, also when newer career evidence
 * waits to be read: only the accepted changes differ from the version the person reviewed.
 */
export async function saveAcceptedProfileChanges(
  command: SaveAcceptedProfileChangesCommand,
): Promise<CanonicalCandidateProfileVersionRecord> {
  const root = resolve(command.root);
  const { profileId, expectedVersion } = command;
  const config = await readWorkspace(root);
  const current =
    command.statements.length === 0
      ? undefined
      : await validateConfiguredKnowledgeSelection(config.candidateKnowledgeSelection);
  const storage = await storageFactory().open(root);
  try {
    const persistence = createCanonicalCandidateProfilePersistenceService(storage);
    const latest = await persistence.getLatestCanonicalCandidateProfile(config.id, profileId);
    const recorded = latest?.profile.candidateKnowledgeSelection;
    if (command.statements.length > 0 && (current === undefined || recorded === undefined)) {
      throw new CliUserError("This profile has no career evidence to save the change next to.");
    }
    const at = new Date().toISOString();
    const edited = await persistence.editLatestCanonicalCandidateProfile({
      workspaceId: config.id,
      profileId,
      expectedVersion,
      updatedAt: at,
      patch: command.patch,
      ...(current === undefined || recorded === undefined
        ? {}
        : { selection: selectionWithStatements(recorded, current, command.statements) }),
    });
    if (!command.reviewed) return edited;
    return await persistence.reviewLatestCanonicalCandidateProfile({
      workspaceId: config.id,
      profileId,
      expectedVersion: edited.profile.version,
      reviewedAt: edited.profile.updatedAt,
    });
  } finally {
    await storage.close();
  }
}
