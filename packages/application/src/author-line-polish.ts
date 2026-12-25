import type { DraftArtifact } from "@draft-loop/schemas";

import { withoutCandidatePossessives } from "./cv-selection-fill-voice.js";

/*
 * Small repairs of the writer's lines that need no new wording (#4099): a heading repeated as the
 * label of its first line ("Education: MSc" under Education) goes, and a possessive that narrates
 * the candidate becomes "the". A line and its claims change together, so each claim still quotes
 * its line. Text that needs no repair keeps the same artifact object.
 */

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

export function withPolishedLines(artifact: DraftArtifact): DraftArtifact {
  const repairs = new Map<string, (text: string) => string>();
  let changed = false;
  const sections = artifact.sections.map((section) => {
    if (section.kind === "header") return section;
    const label = new RegExp(`^${escaped(section.title.trim())}\\s*:\\s*(?=\\S)`, "iu");
    return {
      ...section,
      blocks: section.blocks.map((block, index) => {
        const repair = (text: string) =>
          withoutCandidatePossessives(
            index === 0 ? text.replace(label, "") : text,
            artifact.language,
          );
        const text = repair(block.text);
        if (text === block.text) return block;
        changed = true;
        repairs.set(block.id, repair);
        return { ...block, text };
      }),
    };
  });
  if (!changed) return artifact;
  return {
    ...artifact,
    sections,
    claims: artifact.claims.map((claim) => {
      const repair = repairs.get(claim.blockId ?? "");
      return repair === undefined ? claim : { ...claim, text: repair(claim.text) };
    }),
  };
}
