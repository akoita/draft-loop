import type { ContextSnapshot, RetrievalPort } from "@draft-loop/domain";
import type { CanonicalCandidateProfileStoragePort } from "@draft-loop/storage";
import type { candidateKnowledgeRuntimeRetrieval } from "./candidate-knowledge-retrieval.js";
import { createCanonicalCandidateProfilePersistenceService } from "./candidate-profile-persistence.js";
import { CliUserError } from "./cli-user-error.js";
import {
  mergeProfileFactEvidence,
  type ProfileFactEvidenceCandidate,
  profileFactEvidenceCandidates,
  profileFactEvidenceSlots,
  rankProfileFactEvidence,
} from "./profile-fact-evidence.js";

type RunCandidateRetrieval = NonNullable<ReturnType<typeof candidateKnowledgeRuntimeRetrieval>>;

export const runCandidateProfileUnavailableMessage =
  "The run's reviewed candidate profile is missing or no longer matches its recorded checksum. Start a new run with a current reviewed profile.";

/**
 * Load the exact reviewed profile version a run's context pins and verify its checksum. Any
 * mismatch, a missing version, or a corrupt record fails the run before evidence is retrieved.
 */
export async function loadPinnedProfile(
  storage: Partial<Pick<CanonicalCandidateProfileStoragePort, "getCanonicalCandidateProfile">>,
  workspaceId: string,
  reference: NonNullable<ContextSnapshot["candidateProfileReference"]>,
) {
  if (storage.getCanonicalCandidateProfile === undefined) {
    throw new CliUserError(runCandidateProfileUnavailableMessage);
  }
  let record: Awaited<
    ReturnType<CanonicalCandidateProfileStoragePort["getCanonicalCandidateProfile"]>
  >;
  try {
    // Only the read is used; the storage keeps its own method binding.
    record = await createCanonicalCandidateProfilePersistenceService(
      storage as CanonicalCandidateProfileStoragePort,
    ).getCanonicalCandidateProfile(workspaceId, reference.profileId, reference.version);
  } catch {
    throw new CliUserError(runCandidateProfileUnavailableMessage);
  }
  if (
    record === undefined ||
    record.checksum !== reference.checksum ||
    record.profile.status !== "reviewed"
  ) {
    throw new CliUserError(runCandidateProfileUnavailableMessage);
  }
  return record.profile;
}

/**
 * Fact-first retrieval for a run whose context pins a reviewed candidate profile. The profile is
 * loaded and verified here, when the run starts or resumes. Each evidence query then ranks the
 * profile's grounded facts against the query by keyword, asks the chunk
 * retrieval for the evidence a run without a profile gets, and adds the facts beside it (see
 * profile-fact-evidence). A full-source run
 * already sends every eligible chunk, so it is left unchanged, as is a run without a profile.
 */
export async function withPinnedProfileFacts(
  runtime: RunCandidateRetrieval,
  request: {
    readonly storage: Partial<
      Pick<CanonicalCandidateProfileStoragePort, "getCanonicalCandidateProfile">
    >;
    readonly workspaceId: string;
    readonly context: ContextSnapshot;
  },
): Promise<RunCandidateRetrieval & { readonly knowledgeFactCount?: () => Promise<number> }> {
  const reference = request.context.candidateProfileReference;
  if (reference === undefined) return runtime;
  const profile = await loadPinnedProfile(request.storage, request.workspaceId, reference);
  const manifestSourceIds = new Set(request.context.evidenceManifest.map(({ id }) => id));

  let candidates: Promise<readonly ProfileFactEvidenceCandidate[]> | undefined;
  const factCandidates = () => {
    candidates ??= profileFactEvidenceCandidates({
      profile,
      workspaceId: request.workspaceId,
      manifestSourceIds,
      loadSourceChunks: runtime.loadPinnedSourceChunks,
    });
    return candidates;
  };
  const port: RetrievalPort = {
    queryEvidence: async (text, options) => {
      if ((await runtime.evidenceModeDecision()).effectiveMode === "full-source") {
        return runtime.port.queryEvidence(text, options);
      }
      const limit = options?.limit ?? 20;
      const facts = rankProfileFactEvidence({
        candidates: await factCandidates(),
        query: text,
        limit: profileFactEvidenceSlots(limit),
      });
      // The chunks are exactly those a run without a profile gets, reserved contact, chronology
      // and priority evidence included; facts come on top. Taking the facts' slots out of the
      // chunk limit instead let a long career's reserved evidence squeeze every fact out.
      const chunks = await runtime.port.queryEvidence(text, options);
      if (facts.length === 0) return chunks;
      const reserved = runtime.reservedEvidenceIds(text, limit);
      return mergeProfileFactEvidence({
        facts,
        chunks,
        limit: limit + facts.length,
        isReserved: ({ id }) => reserved.has(id),
      });
    },
  };
  /** Every candidate fact of the pinned profile, whether or not a query selects it. */
  const knowledgeFactCount = async () => (await factCandidates()).length;
  return { ...runtime, port, knowledgeFactCount };
}
