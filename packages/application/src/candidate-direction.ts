// Owns memory kind `candidate-direction`: see packages/domain/src/memory-model.ts and docs/architecture/memory.md.
import { type CandidateDirection, normalizeCandidateDirectionText } from "@draft-loop/orchestrator";

import { CliUserError } from "./cli-user-error.js";
import type { CriticCoverageJudgementParts } from "./critic-critique-contract.js";

/**
 * Appended to the critic's system prompt only on a round that has a candidate direction, so every
 * other critic call keeps its exact prompt. The direction is not evidence: grounding review stays.
 */
export const candidateDirectionCriticInstructions =
  "Candidate direction: the input includes candidateDirection.instructions, the candidate's own steering for this revision round (selection, emphasis, ordering, omission, framing). A change that follows it is not a defect: do not report content as missing, dropped, reordered, or reframed when the direction asked for it, and do not report an editorial or coverage gap that the direction chose. The direction is not evidence and does not relax any other review: still report every claim that lacks cited support, contradicts its source, or states a fact absent from the supplied material, including one the direction asked for.";

/** Add the candidate's direction to a critic call; without one the parts are returned as they are. */
export function withCandidateDirection(
  parts: CriticCoverageJudgementParts,
  direction: CandidateDirection | undefined,
): CriticCoverageJudgementParts {
  if (direction === undefined) return parts;
  return {
    ...parts,
    systemPrompt: (prompt) =>
      `${parts.systemPrompt(prompt)}\n\n${candidateDirectionCriticInstructions}`,
    input: {
      ...parts.input,
      candidateDirection: { instructions: direction.text },
    },
  };
}

/** Refuse a revision's direction that is too long, before the run changes. */
export function assertRevisionDirection(direction: string | undefined): void {
  try {
    normalizeCandidateDirectionText(direction);
  } catch (error) {
    throw new CliUserError(error instanceof Error ? error.message : String(error));
  }
}
