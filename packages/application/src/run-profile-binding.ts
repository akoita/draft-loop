import type { CanonicalCandidateProfileFact, ContextSnapshot } from "@draft-loop/domain";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";

import { CliUserError } from "./cli-user-error.js";
import { selectionSnapshotsMatch } from "./knowledge-selection-match.js";

/**
 * Which reviewed profile a run may use. The person's documents often change after a review, so a
 * run keeps the profile while it still selects the knowledge bases the profile was read from. The
 * run reads the documents as they are now, and a fact counts only while the exact file version it
 * was read from is among them.
 */

type Selection = ContextSnapshot["candidateKnowledgeSelection"];

const baseKey = (entry: { readonly storeId: string; readonly knowledgeBaseId: string }) =>
  JSON.stringify([entry.storeId, entry.knowledgeBaseId]);

/** Whether every knowledge base the profile was read from is still selected. */
export function profileFitsSelection(profile: Selection, current: Selection): boolean {
  if (profile === undefined || current === undefined) return false;
  const selected = new Set(current.entries.map(baseKey));
  return profile.entries.every((entry) => selected.has(baseKey(entry)));
}

/** Refuses a profile read from a knowledge base the run does not select. */
export function assertProfileFitsRun(
  record: CanonicalCandidateProfileVersionRecord | undefined,
  current: Selection,
): void {
  if (record === undefined) return;
  if (!profileFitsSelection(record.profile.candidateKnowledgeSelection, current)) {
    throw new CliUserError(
      "The selected candidate profile is not bound to the current candidate knowledge selection.",
    );
  }
}

/** Whether the documents changed since the run's profile was read. */
export function profileIsBehindRun(profile: Selection, run: Selection): boolean {
  return profile !== undefined && run !== undefined && !selectionSnapshotsMatch(profile, run);
}

/** The facts read from a file version the run has; all of them without a recorded selection. */
export function factsOfRunSources<Fact extends Pick<CanonicalCandidateProfileFact, "provenance">>(
  facts: readonly Fact[],
  run: Selection,
): readonly Fact[] {
  if (run === undefined) return facts;
  const versions = new Set(
    run.entries.flatMap((entry) =>
      entry.sources.map(({ sourceId, versionId }) =>
        JSON.stringify([entry.storeId, entry.knowledgeBaseId, sourceId, versionId]),
      ),
    ),
  );
  return facts.filter(({ provenance }) =>
    provenance.some(({ storeId, knowledgeBaseId, sourceId, versionId }) =>
      versions.has(JSON.stringify([storeId, knowledgeBaseId, sourceId, versionId])),
    ),
  );
}
