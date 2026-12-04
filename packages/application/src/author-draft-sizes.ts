import type { AuthorDraftSizes } from "@draft-loop/orchestrator";
import type { ProviderDiagnosticCount } from "@draft-loop/providers";

/**
 * Content-free sizes of each writer call (#3418), so a short draft can be traced to the step that
 * shrank it: how large the writer's proposal was, what grounding kept, removed or shortened, which
 * required sections it left out, and whether a retry revised the rejected proposal.
 */

/** Sections and blocks of a provider proposal, or `undefined` when it has no sections array. */
export function proposalShape(
  proposal: unknown,
): { readonly sections: number; readonly blocks: number } | undefined {
  if (typeof proposal !== "object" || proposal === null) return undefined;
  const sections = (proposal as { readonly sections?: unknown }).sections;
  if (!Array.isArray(sections)) return undefined;
  let blocks = 0;
  for (const section of sections) {
    const sectionBlocks =
      typeof section === "object" && section !== null
        ? (section as { readonly blocks?: unknown }).blocks
        : undefined;
    if (Array.isArray(sectionBlocks)) blocks += sectionBlocks.length;
  }
  return { sections: sections.length, blocks };
}

/**
 * The size of a rejected proposal as two diagnostic counts, `proposed_sections` and
 * `proposed_blocks`, recorded with the rejection's issue counts.
 */
export function proposalSizeCounts(proposal: unknown): readonly ProviderDiagnosticCount[] {
  const shape = proposalShape(proposal);
  if (shape === undefined) return [];
  return [
    { code: "proposed_sections", count: shape.sections },
    { code: "proposed_blocks", count: shape.blocks },
  ];
}

/** The sizes of an accepted full proposal, from the provider's output and the built artifact. */
export function authorDraftSizes(input: {
  readonly proposal: unknown;
  readonly artifact: { readonly sections: readonly { readonly blocks: readonly unknown[] }[] };
  readonly removedBlocks: number;
  readonly shortenedBlocks: number;
  readonly omittedRequiredSections: readonly string[];
  readonly revisedRejectedProposal: boolean;
}): AuthorDraftSizes {
  const proposed = proposalShape(input.proposal) ?? { sections: 0, blocks: 0 };
  return {
    proposedSections: proposed.sections,
    proposedBlocks: proposed.blocks,
    keptSections: input.artifact.sections.length,
    keptBlocks: input.artifact.sections.reduce((total, { blocks }) => total + blocks.length, 0),
    removedBlocks: input.removedBlocks,
    shortenedBlocks: input.shortenedBlocks,
    omittedRequiredSections: input.omittedRequiredSections.length,
    revisedRejectedProposal: input.revisedRejectedProposal,
  };
}
