import type { AgentExecution } from "@draft-loop/orchestrator";

import { proposalShape } from "./author-draft-sizes.js";

type OutputFinding = NonNullable<AgentExecution<unknown>["outputFindings"]>[number];

/**
 * A retry that writes far less than the proposal it replaces (#3416). After a rejected proposal,
 * the retry is accepted once it passes validation; this compares the draft it built with the
 * rejected proposal's size so a much thinner draft carries a blocking finding instead of becoming
 * the next version silently. Counts only: no draft text is read or recorded.
 */

export const thinDraftCode = "thin-draft";

/** A rejected proposal below this many blocks is too small for the comparison to mean anything. */
export const thinDraftMinimumRejectedBlocks = 6;

/** The share of the rejected proposal's blocks a retry must keep to count as comparable. */
export const thinDraftKeptShare = 0.5;

/** The blocking finding for a retry draft far smaller than the rejected proposal, if it is. */
export function thinRetryFindings(
  rejectedProposal: unknown,
  artifact: { readonly sections: readonly { readonly blocks: readonly unknown[] }[] },
): readonly OutputFinding[] {
  const rejected = proposalShape(rejectedProposal);
  if (rejected === undefined || rejected.blocks < thinDraftMinimumRejectedBlocks) return [];
  const kept = artifact.sections.reduce((total, { blocks }) => total + blocks.length, 0);
  if (kept >= rejected.blocks * thinDraftKeptShare) return [];
  return [
    {
      code: thinDraftCode,
      category: "coverage",
      severity: "error",
      message: `This draft keeps ${kept} of the ${rejected.blocks} blocks the writer first proposed. Request a revision so it covers your evidence again.`,
    },
  ];
}
