import { type DraftArtifact, draftArtifactSchema } from "@draft-loop/schemas";

/**
 * A round's revision as one version above the draft the round started from (#3953). A follow-up
 * patch and a page-fit patch are each built on the draft the patch before them made, so the last
 * one named that unsaved draft as its parent and counted a version for each request. No snapshot
 * holds those drafts in between, so the run's history could not follow the chain and saved
 * nothing for the round. The content is unchanged; only the version and the parent are.
 */
export function asRoundRevision(artifact: DraftArtifact, roundStart: DraftArtifact): DraftArtifact {
  const version = roundStart.version + 1;
  if (artifact.version === version && artifact.parentVersionId === roundStart.id) return artifact;
  return draftArtifactSchema.parse({
    ...artifact,
    version,
    parentVersionId: roundStart.id,
  }) as DraftArtifact;
}
