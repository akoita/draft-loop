import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type {
  AuthorArtifactProposal,
  AuthorRevisionEdit,
  DraftArtifact,
} from "@draft-loop/schemas";

import { omittedRequiredSections } from "./author-omitted-required-sections.js";
import { isRestorableRequiredSection } from "./author-section-restore.js";

/** The draft's sections in the proposal shape the required-section rule reads. */
function sectionsOf(artifact: DraftArtifact): AuthorArtifactProposal {
  return {
    sections: artifact.sections.map(({ title, kind, blocks }) => ({
      title,
      kind,
      blocks: blocks.map(({ type, text }) => ({ type, text, claims: [] })),
    })),
  } as AuthorArtifactProposal;
}

/**
 * The required sections a patched draft may lack, or undefined when the patch must be refused.
 *
 * A revision starts from the writer's own lines, without the sections the app wrote from the
 * profile (#3925). A patch cannot add a section, so refusing every patched draft that lacks one
 * sent each revision of such a draft to a full rewrite (#3948). A section the base already
 * lacked, and the app can write again, is named instead; a section the patch itself emptied,
 * or one the app cannot rebuild, still refuses the patch.
 */
export function toleratedPatchSectionOmissions(input: {
  readonly omitted: readonly string[];
  readonly base: DraftArtifact;
  readonly requiredSections: readonly string[];
  readonly retrievedEvidence: readonly ScoredEvidenceChunk[];
}): readonly string[] | undefined {
  if (input.omitted.length === 0) return [];
  const lackedByBase = new Set(
    omittedRequiredSections(
      sectionsOf(input.base),
      input.requiredSections,
      input.retrievedEvidence,
    ),
  );
  return input.omitted.every(
    (section) => lackedByBase.has(section) && isRestorableRequiredSection(section),
  )
    ? input.omitted
    : undefined;
}

/**
 * Whether every block the patch did not name is still in the grounded draft, word for word.
 *
 * Grounding shortens a line whose wording its evidence does not carry. Refusing any patched draft
 * with a shortened line sent each revision whose edits Haiku wrote loosely to a full rewrite,
 * which lost lines nobody flagged (#3948). A shortened line the patch wrote itself is kept, as the
 * full revision keeps it; a change to a line the patch did not name still refuses the patch.
 */
export function untouchedBlocksKept(
  base: DraftArtifact,
  edits: readonly AuthorRevisionEdit[],
  grounded: DraftArtifact,
): boolean {
  const named = new Set(
    edits.flatMap((edit) => (edit.op === "insert" || edit.blockId === null ? [] : [edit.blockId])),
  );
  const left = new Map<string, number>();
  for (const { blocks } of grounded.sections)
    for (const { text } of blocks) left.set(text, (left.get(text) ?? 0) + 1);
  for (const { blocks } of base.sections)
    for (const { id, text } of blocks) {
      if (named.has(id)) continue;
      const count = left.get(text) ?? 0;
      if (count === 0) return false;
      left.set(text, count - 1);
    }
  return true;
}
