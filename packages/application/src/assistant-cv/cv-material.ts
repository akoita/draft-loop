import { createHash } from "node:crypto";
import { resolve } from "node:path";

import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";

import { createCanonicalCandidateProfilePersistenceService } from "../candidate-profile-persistence.js";
import { CliUserError } from "../cli-user-error.js";
import type { CandidateProfileSelection, OpportunityBriefSelection } from "../index.js";
import {
  assertCanonicalCandidateProfileSelectionCurrent,
  prepareInputs,
  readWorkspace,
  resolveRunWritingPolicy,
  resolveWorkspaceWritingPolicy,
} from "../local.js";
import { createOpportunityPersistenceService } from "../opportunity-persistence.js";
import { openRunCandidateRetrieval } from "../run-evidence-retrieval.js";
import { runSensitivityExclusions } from "../run-sensitivity-exclusions.js";
import { storageFactory } from "../storage-factory.js";
import { resolveRunApplication } from "../workspace-applications.js";

/*
 * What the candidate's own assistant writes a CV from (#4385): the job, the candidate's rules and
 * the passages a run started now would send its writer. It is worked out the way a run does it, so
 * withheld sections and facts kept out of a CV stay out here too. Nothing is saved.
 */

export interface CvWritingMaterialCommand {
  readonly root: string;
  readonly applicationId: string;
  readonly opportunityBrief: OpportunityBriefSelection;
  /** The reviewed profile whose held-back facts stay out; absent when none is reviewed. */
  readonly candidateProfile?: CandidateProfileSelection;
}

export interface CvWritingMaterial {
  /** Names the exact job, rules and passages, so a CV is never checked against other ones. */
  readonly id: string;
  readonly context: ContextSnapshot;
  readonly evidence: readonly ScoredEvidenceChunk[];
}

function materialId(context: ContextSnapshot, evidence: readonly ScoredEvidenceChunk[]): string {
  const { jobDescription, requirements, candidateInstructions, language, writingPolicy } = context;
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        jobDescription,
        requirements,
        candidateInstructions,
        language,
        writingPolicy ?? null,
        evidence.map(({ id }) => id),
      ]),
      "utf8",
    )
    .digest("hex");
  return `cvm_${digest.slice(0, 32)}`;
}

export async function readCvWritingMaterial(
  command: CvWritingMaterialCommand,
): Promise<CvWritingMaterial> {
  const root = resolve(command.root);
  const saved = await readWorkspace(root);
  const application = await resolveRunApplication(root, saved, command);
  const storage = await storageFactory().open(root);
  try {
    const { config, record: policy } = await resolveWorkspaceWritingPolicy(root, saved, storage);
    const { briefId, version } = command.opportunityBrief;
    const brief = await createOpportunityPersistenceService(storage).getOpportunityBrief(
      config.id,
      briefId,
      version,
    );
    if (brief === undefined) {
      throw new CliUserError("The selected opportunity brief version was not found.");
    }
    const profile =
      command.candidateProfile === undefined
        ? undefined
        : await createCanonicalCandidateProfilePersistenceService(
            storage,
          ).getCanonicalCandidateProfile(
            config.id,
            command.candidateProfile.profileId,
            command.candidateProfile.version,
          );
    if (command.candidateProfile !== undefined && profile === undefined) {
      throw new CliUserError("The selected candidate profile version was not found.");
    }
    // A run may start without an outdated profile; here that would hand over held-back facts.
    if (profile !== undefined) await assertCanonicalCandidateProfileSelectionCurrent(root, profile);
    const context = await prepareInputs(
      root,
      application.withJob(config),
      brief,
      await resolveRunWritingPolicy(
        storage,
        config.id,
        policy,
        undefined,
        command.opportunityBrief,
        brief,
      ),
      profile === undefined
        ? undefined
        : {
            profileId: profile.profile.id,
            version: profile.profile.version,
            checksum: profile.checksum,
          },
    );
    const retrieval = await openRunCandidateRetrieval(
      // Only what a read needs: without the audit trail the usage levels in force now apply.
      {
        appendCandidateKnowledgeRetrievalTrace: async () => {
          throw new Error("Reading a CV's material records no retrieval trace.");
        },
        getCanonicalCandidateProfile: (...args) => storage.getCanonicalCandidateProfile(...args),
        listCanonicalCandidateProfileVersions: (...args) =>
          storage.listCanonicalCandidateProfileVersions(...args),
      },
      root,
      config,
      context,
      await runSensitivityExclusions(root, config, context),
    );
    const evidence = await retrieval.fullSourceEvidence();
    if (evidence.length === 0) {
      throw new CliUserError(
        "This workspace has no career evidence to hand over whole. Select sources and use the full-source evidence mode.",
      );
    }
    return { id: materialId(context, evidence), context, evidence };
  } finally {
    await storage.close();
  }
}
