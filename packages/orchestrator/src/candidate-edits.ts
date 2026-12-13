import type { ArtifactEvidenceReference, DraftArtifact } from "@draft-loop/schemas";
import { RunTransitionError } from "./run-transition-error.js";

/** The candidate's replacement text for one block of the reviewed draft. */
export interface CandidateBlockEdit {
  readonly blockId: string;
  readonly text: string;
}

/**
 * A line the candidate adds to the reviewed draft: a bullet placed after one of its blocks, with
 * the evidence the line rests on.
 */
export interface CandidateBlockAddition {
  /** Names the addition, so its block, claim and decision ids are stable. */
  readonly additionId: string;
  readonly afterBlockId: string;
  readonly text: string;
  readonly evidence: readonly ArtifactEvidenceReference[];
}

/** The suffix of the version the candidate's review edits produce from the reviewed one. */
export const CANDIDATE_EDIT_VERSION_SUFFIX = "-candidate-edits";

/**
 * The id of the draft the critic reviewed: the parent of a version the candidate's review edits
 * produced, else the artifact's own id.
 */
export function reviewedArtifactId(
  artifact: Pick<DraftArtifact, "id"> & Partial<Pick<DraftArtifact, "parentVersionId">>,
): string {
  const parent = artifact.parentVersionId;
  return parent !== undefined &&
    parent !== null &&
    artifact.id === `${parent}${CANDIDATE_EDIT_VERSION_SUFFIX}`
    ? parent
    : artifact.id;
}

export const CANDIDATE_EDIT_RATIONALE = "The candidate edited this block in the review.";

const CANDIDATE_EDIT_DECISION_PREFIX = "decision-candidate-edit-";

export const CANDIDATE_ADDITION_RATIONALE = "The candidate added this line in the review.";

const CANDIDATE_ADDITION_DECISION_PREFIX = "decision-candidate-add-";

/** The id of the block one of the candidate's additions makes. */
export function candidateAddedBlockId(additionId: string): string {
  return `candidate-added-${additionId}`;
}

/** The blocks the candidate added to this version in the review. */
export function candidateAddedBlockIds(artifact: DraftArtifact): ReadonlySet<string> {
  return new Set(
    artifact.decisions
      .filter(
        (decision) =>
          decision.type === "edit" && decision.id.startsWith(CANDIDATE_ADDITION_DECISION_PREFIX),
      )
      .map((decision) =>
        candidateAddedBlockId(decision.id.slice(CANDIDATE_ADDITION_DECISION_PREFIX.length)),
      ),
  );
}

/** The blocks whose text the candidate's review edits set in this version (#1901). */
export function candidateEditedBlockIds(artifact: DraftArtifact): ReadonlySet<string> {
  return new Set(
    artifact.decisions
      .filter(
        (decision) =>
          decision.type === "edit" && decision.id.startsWith(CANDIDATE_EDIT_DECISION_PREFIX),
      )
      .map((decision) => decision.id.slice(CANDIDATE_EDIT_DECISION_PREFIX.length)),
  );
}

/**
 * The version the candidate approves when they edited blocks in the review (#1899): the reviewed
 * artifact with each edited block's text replaced and one `edit` decision per block. The critic
 * never saw the new wording, so every claim in an edited block drops to `unverified`; it keeps its
 * evidence links, and a block's only claim takes the new text so final checks judge what is
 * actually exported. Each addition becomes one bullet after the block it names, in the order
 * given, with one unverified substantive claim that carries the addition's evidence, so the final
 * checks judge the added line like any other. Null when no edit changes any text and nothing is
 * added, so approval binds the reviewed version.
 */
export function applyCandidateEdits(
  artifact: DraftArtifact,
  edits: readonly CandidateBlockEdit[],
  createdAt: string,
  additions: readonly CandidateBlockAddition[] = [],
): DraftArtifact | null {
  const blocks = new Map(
    artifact.sections.flatMap((section) => section.blocks.map((block) => [block.id, block])),
  );
  const replacements = new Map<string, string>();
  for (const edit of edits) {
    const block = blocks.get(edit.blockId);
    if (block === undefined)
      throw new RunTransitionError(`The edited block ${edit.blockId} is not in the draft.`);
    const text = edit.text.trim();
    if (text === "")
      throw new RunTransitionError(`The edit to block ${edit.blockId} leaves it empty.`);
    if (text === block.text) replacements.delete(edit.blockId);
    else replacements.set(edit.blockId, text);
  }
  const added = new Map<string, CandidateBlockAddition>();
  for (const addition of additions) {
    if (!blocks.has(addition.afterBlockId))
      throw new RunTransitionError(
        `The block ${addition.afterBlockId} an added line follows is not in the draft.`,
      );
    const text = addition.text.trim();
    if (text === "")
      throw new RunTransitionError(`The added line ${addition.additionId} is empty.`);
    if (blocks.has(candidateAddedBlockId(addition.additionId)))
      throw new RunTransitionError(
        `The added line ${addition.additionId} is already in the draft.`,
      );
    added.delete(addition.additionId);
    added.set(addition.additionId, { ...addition, text });
  }
  if (replacements.size === 0 && added.size === 0) return null;
  const addedAfter = (blockId: string) =>
    [...added.values()].filter((addition) => addition.afterBlockId === blockId);

  const editedClaimIds = new Set(
    [...replacements.keys()].flatMap((blockId) => blocks.get(blockId)?.claimIds ?? []),
  );
  const editedClaims = artifact.claims.map((claim) => {
    if (!editedClaimIds.has(claim.id)) return claim;
    const text = replacements.get(claim.blockId);
    const onlyClaim = blocks.get(claim.blockId)?.claimIds.length === 1;
    return {
      ...claim,
      status: "unverified" as const,
      ...(onlyClaim && text !== undefined ? { text } : {}),
    };
  });
  return {
    ...artifact,
    id: `${artifact.id}${CANDIDATE_EDIT_VERSION_SUFFIX}`,
    version: artifact.version + 1,
    parentVersionId: artifact.id,
    createdAt,
    sections: artifact.sections.map((section) => ({
      ...section,
      blocks: section.blocks.flatMap((block) => {
        const text = replacements.get(block.id);
        return [
          text === undefined ? block : { ...block, text },
          ...addedAfter(block.id).map((addition) => ({
            id: candidateAddedBlockId(addition.additionId),
            type: "bullet" as const,
            text: addition.text,
            claimIds: [addedClaimId(addition.additionId)],
          })),
        ];
      }),
    })),
    claims: [
      ...editedClaims,
      ...artifact.sections.flatMap((section) =>
        section.blocks.flatMap((block) =>
          addedAfter(block.id).map((addition) => ({
            id: addedClaimId(addition.additionId),
            text: addition.text,
            sectionId: section.id,
            blockId: candidateAddedBlockId(addition.additionId),
            substantive: true,
            status: "unverified" as const,
            evidence: [...addition.evidence],
          })),
        ),
      ),
    ],
    decisions: [
      ...artifact.decisions,
      ...[...replacements.keys()].map((blockId) => ({
        id: `${CANDIDATE_EDIT_DECISION_PREFIX}${blockId}`,
        type: "edit" as const,
        rationale: CANDIDATE_EDIT_RATIONALE,
        createdAt,
      })),
      ...[...added.keys()].map((additionId) => ({
        id: `${CANDIDATE_ADDITION_DECISION_PREFIX}${additionId}`,
        type: "edit" as const,
        rationale: CANDIDATE_ADDITION_RATIONALE,
        createdAt,
        claimId: addedClaimId(additionId),
      })),
    ],
  };
}

function addedClaimId(additionId: string): string {
  return `claim-${candidateAddedBlockId(additionId)}`;
}
