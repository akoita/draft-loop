import type { CanonicalCandidateProfile, ContextSnapshot } from "@draft-loop/domain";
import type {
  CandidateKnowledgeLexicalStoragePort,
  CanonicalCandidateProfileStoragePort,
} from "@draft-loop/storage";
import type { PassageVectorStore } from "@draft-loop/storage/passage-vectors";
import { latestReviewedProfile } from "./agent-profile-suggestions.js";
import { createPinnedCandidateKnowledgeSourceReferenceChunkLoader } from "./candidate-experience-body-evidence.js";
import {
  type CandidateKnowledgeRuntimeConfig,
  candidateKnowledgeRuntimeRetrieval,
} from "./candidate-knowledge-retrieval.js";
import {
  type CandidateKnowledgeSensitivityExclusions,
  createCandidateKnowledgeSensitivityExclusions,
} from "./candidate-knowledge-sensitivity-exclusion.js";
import { CliUserError } from "./cli-user-error.js";
import { withRequirementPickedEvidence } from "./requirement-picked-evidence.js";
import type { RunEmbedderOptions } from "./run-embedder.js";
import { withFactUsageExclusions } from "./run-fact-usage-exclusions.js";
import { type RunFactUsageStorage, runFactUsage } from "./run-fact-usage-snapshot.js";
import { loadPinnedProfile, withPinnedProfileFacts } from "./run-profile-fact-retrieval.js";
import {
  enabledRequirementEvidenceMapUses,
  withRequirementEvidenceMap,
} from "./run-requirement-evidence-map.js";
import { readWorkspaceEvidenceMode } from "./workspace-evidence-mode.js";

type RunProfileStorage = Partial<
  Pick<
    CanonicalCandidateProfileStoragePort,
    "getCanonicalCandidateProfile" | "listCanonicalCandidateProfileVersions"
  >
>;

/**
 * The profile that says which facts a run holds back. A run that pins none still has one when the
 * workspace does: the newest reviewed version, else the newest draft, as they were when the run
 * started, so a resume holds back the same facts.
 */
async function heldBackFactsProfile(
  storage: RunProfileStorage,
  workspaceId: string,
  context: ContextSnapshot,
): Promise<CanonicalCandidateProfile | undefined> {
  const reference = context.candidateProfileReference;
  if (reference !== undefined) return loadPinnedProfile(storage, workspaceId, reference);
  const saved = (await storage.listCanonicalCandidateProfileVersions?.(workspaceId)) ?? [];
  const profiles = saved
    .map(({ profile }) => profile)
    .filter(({ updatedAt }) => updatedAt <= context.createdAt);
  return (
    latestReviewedProfile(profiles) ??
    profiles.reduce<CanonicalCandidateProfile | undefined>(
      (newest, profile) =>
        newest === undefined || profile.updatedAt > newest.updatedAt ? profile : newest,
      undefined,
    )
  );
}

/**
 * The run's withheld-section filter, extended with the source text of the facts the person holds
 * back from a CV (#2304). Unchanged without a pinned selection or any profile.
 */
async function heldBackFactsWithheld(
  storage: RunProfileStorage & RunFactUsageStorage,
  root: string,
  config: CandidateKnowledgeRuntimeConfig,
  context: ContextSnapshot,
  withheld: CandidateKnowledgeSensitivityExclusions | undefined,
): Promise<CandidateKnowledgeSensitivityExclusions | undefined> {
  const binding = config.candidateKnowledgeSelection;
  const selection = context.candidateKnowledgeSelection;
  if (binding === undefined || selection === undefined) return withheld;
  const profile = await heldBackFactsProfile(storage, config.id, context);
  if (profile === undefined) return withheld;
  return withFactUsageExclusions({
    usage: await runFactUsage({
      storage,
      root,
      workspaceId: config.id,
      contextSnapshotId: context.id,
    }),
    workspaceId: config.id,
    context,
    profile,
    sources: selection.entries.flatMap(({ storeId, knowledgeBaseId, sources }) =>
      sources.map(({ sourceId, versionId }) => ({ storeId, knowledgeBaseId, sourceId, versionId })),
    ),
    withheld: withheld ?? createCandidateKnowledgeSensitivityExclusions(binding.entries, selection),
    loadSourceChunks: createPinnedCandidateKnowledgeSourceReferenceChunkLoader(
      binding.entries,
      selection,
    ),
  });
}

export const runWithoutEvidenceMessage =
  "This run has no career evidence selected. Start a new run.";

/**
 * Build a run's candidate-knowledge retrieval with the workspace evidence mode in force, read
 * here once when a run starts or resumes, and failing closed when it cannot be read. When the
 * run's context pins a reviewed candidate profile, that exact version is loaded and verified here
 * too, and its facts lead the evidence (see run-profile-fact-retrieval). A run whose full source
 * passes the workspace cost cap adds requirement-picked chunks (see requirement-picked-evidence).
 */
export async function openRunCandidateRetrieval(
  storage: Pick<CandidateKnowledgeLexicalStoragePort, "appendCandidateKnowledgeRetrievalTrace"> &
    RunProfileStorage &
    RunFactUsageStorage & { readonly passageVectors?: PassageVectorStore },
  root: string,
  config: CandidateKnowledgeRuntimeConfig,
  context: ContextSnapshot,
  withheld?: CandidateKnowledgeSensitivityExclusions,
  /** Injection point for the model location and embedder; tests use it, runs use the defaults. */
  embedderOptions: RunEmbedderOptions = {},
) {
  const { mode, maxEvidenceTokens } = await readWorkspaceEvidenceMode(root);
  const runtime = candidateKnowledgeRuntimeRetrieval(
    storage,
    config,
    context,
    await heldBackFactsWithheld(storage, root, config, context, withheld),
    mode,
    maxEvidenceTokens,
  );
  if (runtime === undefined) throw new CliUserError(runWithoutEvidenceMessage);
  const withFacts = await withPinnedProfileFacts(runtime, {
    storage,
    workspaceId: config.id,
    context,
  });
  const mapped = withRequirementEvidenceMap(withFacts, context, {
    ...embedderOptions,
    ...(storage.passageVectors === undefined
      ? {}
      : { passageVectors: { store: storage.passageVectors, workspaceId: config.id } }),
  });
  // Outermost, so the picks are added to the final selection, profile facts included.
  const picked = withRequirementPickedEvidence(mapped, context, {
    useEvidenceMap: enabledRequirementEvidenceMapUses().has("fallback"),
  });
  // The CV selection step (#3543) reads the job and the pinned profile from the run's context.
  return { ...picked, selectionContext: context };
}
