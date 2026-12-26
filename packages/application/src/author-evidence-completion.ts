import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AuthorArtifactProposal } from "@draft-loop/schemas";

import { completeAuthorClaimCoverage } from "./author-claim-coverage-completion.js";
import { extractProtectedValues, supportsProtectedValue } from "./author-grounding.js";
import { completeCvProposalIssues } from "./complete-cv.js";
import { rememberedForEvidence } from "./evidence-memo.js";
import {
  supportsSingleWordName,
  unsupportedSingleWordNames,
} from "./single-word-name-grounding.js";

type ProposalSection = AuthorArtifactProposal["sections"][number];
type ProposalBlock = ProposalSection["blocks"][number];

/**
 * The most passages the app adds for one value or name of a claim (#4149). A year or a short
 * acronym stands in a hundred passages of a full career source, and every later request of the
 * run carried each of those links.
 */
export const maximumPassagesPerValue = 3;

/** Passages that hold the value as a word of its own, before those that only contain its letters. */
function closestFirst(
  chunks: readonly ScoredEvidenceChunk[],
  value: string,
): readonly ScoredEvidenceChunk[] {
  const words = value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const whole = new RegExp(`(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}])`, "iu");
  return [
    ...chunks.filter(({ text }) => whole.test(text)),
    ...chunks.filter(({ text }) => !whole.test(text)),
  ];
}

function completedEvidenceChunkIds(
  claim: ProposalBlock["claims"][number],
  retrievedEvidence: readonly ScoredEvidenceChunk[],
  limit: number,
): readonly string[] | null {
  if (!claim.substantive) return null;

  const protectedValues = extractProtectedValues(claim.text);
  const citedTexts = claim.evidenceChunkIds.map(
    (id) => retrievedEvidence.find((chunk) => chunk.id === id)?.text ?? "",
  );
  const uncitedNames = unsupportedSingleWordNames(claim.text, citedTexts);
  if (protectedValues.length === 0 && uncitedNames.length === 0) return null;

  const completedIds: string[] = [];
  const seen = new Set<string>();
  for (const chunkId of claim.evidenceChunkIds) {
    if (seen.has(chunkId)) continue;
    seen.add(chunkId);
    completedIds.push(chunkId);
  }

  const supporting = [
    ...protectedValues.map((value) => ({ value, supports: supportsProtectedValue })),
    ...uncitedNames.map((value) => ({ value, supports: supportsSingleWordName })),
  ].flatMap(({ value, supports }) =>
    closestFirst(
      retrievedEvidence.filter((chunk) => supports(chunk.text, value)),
      value,
    ).slice(0, limit),
  );
  const added = new Set(supporting.map(({ id }) => id));
  for (const chunk of retrievedEvidence) {
    if (!added.has(chunk.id) || seen.has(chunk.id)) continue;
    seen.add(chunk.id);
    completedIds.push(chunk.id);
  }

  if (
    completedIds.length === claim.evidenceChunkIds.length &&
    completedIds.every((chunkId, index) => chunkId === claim.evidenceChunkIds[index])
  ) {
    return null;
  }
  return completedIds;
}

function completedBlock(
  block: ProposalBlock,
  retrievedEvidence: readonly ScoredEvidenceChunk[],
  limit: number,
): ProposalBlock {
  let changed = false;
  const claims = block.claims.map((claim) => {
    const evidenceChunkIds = rememberedForEvidence(
      retrievedEvidence,
      "completed-citations",
      [claim.substantive, claim.text, claim.evidenceChunkIds, String(limit)],
      () => completedEvidenceChunkIds(claim, retrievedEvidence, limit),
    );
    if (evidenceChunkIds === null) return claim;
    changed = true;
    return { ...claim, evidenceChunkIds: [...evidenceChunkIds] };
  });
  return changed ? { ...block, claims } : block;
}

const issueCount = (
  section: ProposalSection,
  block: ProposalBlock,
  retrievedEvidence: readonly ScoredEvidenceChunk[],
): number =>
  completeCvProposalIssues(
    // The caller covers each line's claims next, from the passages cited here.
    completeAuthorClaimCoverage({ sections: [{ ...section, blocks: [block] }] }, retrievedEvidence),
    retrievedEvidence,
  ).length;

/**
 * The block with a few passages per value, or with every supporting passage when the few leave a
 * check failing that all of them pass, such as a date range that one other passage states whole.
 */
function sufficientlyCited(
  section: ProposalSection,
  block: ProposalBlock,
  retrievedEvidence: readonly ScoredEvidenceChunk[],
): ProposalBlock {
  const few = completedBlock(block, retrievedEvidence, maximumPassagesPerValue);
  if (few === block) return block;
  const open = issueCount(section, few, retrievedEvidence);
  if (open === 0) return few;
  const all = completedBlock(block, retrievedEvidence, Number.POSITIVE_INFINITY);
  return issueCount(section, all, retrievedEvidence) < open ? all : few;
}

/**
 * Complete omitted exact-value and single-word-name citations using only the
 * retrieved evidence.
 * Claim text and surrounding proposal content remain provider-owned and unchanged.
 */
export function completeAuthorEvidenceCitations(
  proposal: AuthorArtifactProposal,
  retrievedEvidence: readonly ScoredEvidenceChunk[],
): AuthorArtifactProposal {
  let proposalChanged = false;
  const sections = proposal.sections.map((section) => {
    const blocks = section.blocks.map((block) =>
      sufficientlyCited(section, block, retrievedEvidence),
    );
    if (blocks.every((block, index) => block === section.blocks[index])) return section;
    proposalChanged = true;
    return { ...section, blocks };
  });

  return proposalChanged ? { ...proposal, sections } : proposal;
}
