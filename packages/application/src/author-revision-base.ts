import type { DraftArtifact } from "@draft-loop/schemas";
import { restoredContactBlockPrefix } from "./author-contact-restore.js";
import { restoredRoleBlockPrefix } from "./author-role-restore.js";
import { restoredSectionPrefix } from "./author-section-restore.js";
import { selectionFillBlockPrefix } from "./cv-selection-fill.js";
import { isDatedHeader } from "./role-header-match.js";

const appWrittenPrefixes = [
  restoredRoleBlockPrefix,
  selectionFillBlockPrefix,
  restoredSectionPrefix,
  restoredContactBlockPrefix,
] as const;

/** Whether the app wrote this block from the profile after the writer's draft (#3891, #3893, #3914). */
export function isAppWrittenBlock(blockId: string): boolean {
  return appWrittenPrefixes.some((prefix) => blockId.startsWith(prefix));
}

/**
 * The app's job lines that stand over the writer's own lines (#4083). Taking one out would put
 * those lines under the job before it, so it stays in what the writer revises.
 */
export function headersOverWriterLines(artifact: DraftArtifact): ReadonlySet<string> {
  return new Set(
    artifact.sections.flatMap(({ blocks }) =>
      blocks.flatMap(({ id }, index) => {
        if (!id.startsWith(restoredRoleBlockPrefix)) return [];
        const rest = blocks.slice(index + 1);
        const end = rest.findIndex((block) => isDatedHeader(block));
        const lines = end < 0 ? rest : rest.slice(0, end);
        return lines.some((line) => line.type === "bullet" && !isAppWrittenBlock(line.id))
          ? [id]
          : [];
      }),
    ),
  );
}

/**
 * The draft a revision starts from: the writer's own blocks, without the lines the app added.
 *
 * Those lines cite the career profile, not a passage retrieved for the writer, so a revision
 * cannot cite them again: a targeted revision of a draft holding one is refused whole, and a full
 * one loses them, or fails when a required section the app wrote is emptied (#3925). The app
 * adds them again after the revision, so the writer only ever revises its own lines.
 */
export function withoutAppWrittenBlocks(
  artifact: DraftArtifact,
  /** App lines handed to the writer, by block id (#4004). */
  handed: ReadonlySet<string> = new Set(),
): DraftArtifact {
  const heading = headersOverWriterLines(artifact);
  const removed = new Set(
    artifact.sections.flatMap(({ blocks }) =>
      blocks
        .filter(({ id }) => isAppWrittenBlock(id) && !handed.has(id) && !heading.has(id))
        .map(({ id }) => id),
    ),
  );
  if (removed.size === 0) return artifact;
  return {
    ...artifact,
    sections: artifact.sections
      .map((section) => ({
        ...section,
        blocks: section.blocks.filter(({ id }) => !removed.has(id)),
      }))
      .filter(({ blocks }) => blocks.length > 0),
    claims: artifact.claims.filter(({ blockId }) => !removed.has(blockId)),
  };
}
