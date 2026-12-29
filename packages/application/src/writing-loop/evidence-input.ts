import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { PromptCacheLayout } from "@draft-loop/providers";

import { type ModelFacingEvidenceChunk, modelFacingRunEvidence } from "../model-facing-evidence.js";
import {
  createRequirementAchievementPlan,
  type PreferredRequirementEvidence,
} from "../requirement-achievement-plan.js";
import { sharedEvidenceEnabled } from "./setting.js";

/*
 * What the writer and the reviewer both read before anything about the CV: the job, the passages
 * and the suggested proofs. It is most of what either call costs.
 */

/** Passages of one source that follow each other, each text under its passage id. */
export interface PassageGroup {
  readonly source: string;
  readonly passages: Readonly<Record<string, string>>;
}

/** Says how the short form reads; the prompts describe passages without their layout. */
export const passageGroupsNote =
  "retrievedEvidence lists the passages by source: in passages, each key is a passage's id and its value is the passage.";

/** The passages in their order, without the wrapper and line numbers no prompt of the loop uses. */
export function passageGroups(
  evidence: readonly ModelFacingEvidenceChunk[],
): readonly PassageGroup[] {
  const groups: { source: string; passages: Record<string, string> }[] = [];
  for (const { id, sourceId, text } of evidence) {
    const last = groups.at(-1);
    if (last?.source === sourceId) last.passages[id] = text;
    else groups.push({ source: sourceId, passages: { [id]: text } });
  }
  return groups;
}

export interface LoopEvidenceInput {
  /** The input members every call of the run repeats, in the order they are sent. */
  readonly input: Readonly<Record<string, unknown>>;
  readonly cache: Pick<PromptCacheLayout, "stableInputMembers" | "sharedInputMembers">;
  readonly systemPrompt: string;
}

/**
 * The start of every call of a run. With shared evidence, the passages come first: they are the
 * same for the person's next job, while the job, its requirements and the suggestions are not, so
 * nothing about the job may stand before them.
 */
export function loopEvidenceInput(
  prompt: string,
  context: Pick<ContextSnapshot, "requirements">,
  promptContext: ContextSnapshot,
  retrievedEvidence: readonly ScoredEvidenceChunk[],
  preferred?: PreferredRequirementEvidence,
  shared = sharedEvidenceEnabled(),
): LoopEvidenceInput {
  const evidence = modelFacingRunEvidence(
    retrievedEvidence,
    createRequirementAchievementPlan(context.requirements, retrievedEvidence, preferred),
  );
  const { achievementPlan } = evidence;
  return shared
    ? {
        systemPrompt: `${prompt}\n\n${passageGroupsNote}`,
        input: {
          retrievedEvidence: passageGroups(evidence.retrievedEvidence),
          context: promptContext,
          achievementPlan,
        },
        cache: { stableInputMembers: 3, sharedInputMembers: 1 },
      }
    : {
        systemPrompt: prompt,
        input: {
          context: promptContext,
          retrievedEvidence: evidence.retrievedEvidence,
          achievementPlan,
        },
        cache: { stableInputMembers: 3 },
      };
}
