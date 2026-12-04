import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AgentExecution } from "@draft-loop/orchestrator";
import type { AuthorArtifactProposal } from "@draft-loop/schemas";

import { requiredSectionProposalIssues } from "./required-section-evidence.js";

export const omittedRequiredSectionCode = "required-section-evidence-omitted";

type OutputFinding = NonNullable<AgentExecution<unknown>["outputFindings"]>[number];

/**
 * The required sections the author's own proposal leaves out or leaves empty although the
 * retrieved evidence supports them (#3415). Section names come from the output constraints, so
 * they hold no candidate content.
 */
export function omittedRequiredSections(
  proposal: AuthorArtifactProposal,
  requiredSections: readonly string[],
  retrievedEvidence: readonly ScoredEvidenceChunk[],
): readonly string[] {
  return requiredSections.filter(
    (section) => requiredSectionProposalIssues(proposal, [section], retrievedEvidence).length > 0,
  );
}

/**
 * One blocking finding per required section the author left out of a draft that was kept, so the
 * critic and the candidate see the gap instead of losing the whole draft to a retry.
 */
export function omittedRequiredSectionFindings(
  sections: readonly string[],
): readonly OutputFinding[] {
  return sections.map((section) => ({
    code: omittedRequiredSectionCode,
    category: "coverage",
    severity: "error",
    message: `The draft leaves out the ${section} section although your career evidence supports it. Request a revision to add it.`,
  }));
}
