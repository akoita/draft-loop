import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AuthorArtifactProposal } from "@draft-loop/schemas";

import { claimCoverageIssues } from "./claim-coverage.js";
import { rememberedForEvidence } from "./evidence-memo.js";
import { completeStructuredFieldClaims } from "./structured-field-completion.js";

function normalized(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("en-US").replace(/\s+/gu, " ").trim();
}

type ProposalBlock = AuthorArtifactProposal["sections"][number]["blocks"][number];

/** The claims a block whose text its own claims do not cover gains from the evidence. */
function missingClaims(
  block: ProposalBlock,
  retrievedEvidence: readonly ScoredEvidenceChunk[],
): ProposalBlock["claims"] {
  const blockText = normalized(block.text);
  if (blockText === "") return [];
  const citedIds = new Set(
    block.claims.filter((claim) => claim.substantive).flatMap((claim) => claim.evidenceChunkIds),
  );
  const supportingChunkIds = retrievedEvidence
    .filter((chunk) => citedIds.has(chunk.id) && normalized(chunk.text).includes(blockText))
    .map((chunk) => chunk.id);
  if (supportingChunkIds.length > 0) {
    return [{ text: block.text, substantive: true, evidenceChunkIds: supportingChunkIds }];
  }
  return completeStructuredFieldClaims(block, retrievedEvidence).claims.slice(block.claims.length);
}

/**
 * Add full-span claim metadata only when an uncovered block is reproduced in
 * retrieved evidence already cited by a substantive claim in that block.
 * Otherwise, add claims for separated fields reproduced verbatim in evidence.
 */
export function completeAuthorClaimCoverage(
  proposal: AuthorArtifactProposal,
  retrievedEvidence: readonly ScoredEvidenceChunk[],
): AuthorArtifactProposal {
  const uncoveredBlocks = new Set(
    claimCoverageIssues(proposal).map(
      (issue) => `${String(issue.path[1])}:${String(issue.path[3])}`,
    ),
  );
  if (uncoveredBlocks.size === 0) return proposal;

  let proposalChanged = false;
  const sections = proposal.sections.map((section, sectionIndex) => {
    let sectionChanged = false;
    const blocks = section.blocks.map((block, blockIndex) => {
      if (!uncoveredBlocks.has(`${sectionIndex}:${blockIndex}`)) return block;

      const added = rememberedForEvidence(
        retrievedEvidence,
        "missing-claims",
        [block.text, block.claims],
        () => missingClaims(block, retrievedEvidence),
      );
      if (added.length === 0) return block;
      sectionChanged = true;
      return { ...block, claims: [...block.claims, ...structuredClone(added)] };
    });
    if (!sectionChanged) return section;
    proposalChanged = true;
    return { ...section, blocks };
  });

  return proposalChanged ? { ...proposal, sections } : proposal;
}
