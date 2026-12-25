import type { DraftArtifact } from "@draft-loop/schemas";
import type { ValidationIssue } from "@draft-loop/validation";

import { isAppWrittenBlock } from "./author-revision-base.js";

/*
 * A finding on one accomplishment of a shared line (#4102). In a full bullet series the app writes
 * two accomplishments on one line (#4017). When a finding named the claim of one, a revision that
 * took the line out lost the other too, with no room left to add it again. Such a line is split
 * into one line per accomplishment before the revision, so only the named one is at stake.
 */

const claimPrefix = "claim-";

export interface SplitAppLines {
  readonly artifact: DraftArtifact;
  /** The lines split off that no finding names, by block id. */
  readonly spared: ReadonlySet<string>;
}

/** The draft with each app line that holds a named and an unnamed claim split, claim by claim. */
export function splitSharedAppLines(
  artifact: DraftArtifact,
  findings: readonly Pick<ValidationIssue, "claimId" | "blockId">[],
): SplitAppLines {
  const named = new Set(findings.flatMap(({ claimId }) => claimId ?? []));
  // A finding that names a line and no claim concerns the whole line.
  const whole = new Set(
    findings.flatMap(({ blockId, claimId }) => (claimId === undefined ? (blockId ?? []) : [])),
  );
  const claims = new Map(artifact.claims.map((claim) => [claim.id, claim]));
  const moved = new Map<string, string>();
  const spared = new Set<string>();
  const sections = artifact.sections.map((section) => ({
    ...section,
    blocks: section.blocks.flatMap((block) => {
      const held = block.claimIds.flatMap((id) => claims.get(id) ?? []);
      const splits =
        isAppWrittenBlock(block.id) &&
        !whole.has(block.id) &&
        held.length > 1 &&
        held.length === block.claimIds.length &&
        held.some(({ id }) => named.has(id)) &&
        held.some(({ id }) => !named.has(id)) &&
        held.every(({ id }) => id.startsWith(claimPrefix));
      if (!splits) return [block];
      return held.map(({ id, text }) => {
        const own = id.slice(claimPrefix.length);
        moved.set(id, own);
        if (!named.has(id)) spared.add(own);
        return { ...block, id: own, text, claimIds: [id] };
      });
    }),
  }));
  if (moved.size === 0) return { artifact, spared };
  return {
    artifact: {
      ...artifact,
      sections,
      claims: artifact.claims.map((claim) => {
        const blockId = moved.get(claim.id);
        return blockId === undefined ? claim : { ...claim, blockId };
      }),
    },
    spared,
  };
}
