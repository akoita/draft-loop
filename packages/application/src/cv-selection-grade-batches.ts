import { addBilledUsage, type JsonObject, type ModelResponse } from "@draft-loop/providers";

import {
  maximumGradedPairs,
  parseRequirementEvidenceGrades,
  type RequirementEvidenceGradeAnswer,
  requirementEvidenceGradeInput,
  requirementEvidenceGradeOutputSchema,
  requirementEvidenceGradeSystemPrompt,
} from "./requirement-evidence-grade.js";
import type { RequirementEvidenceMap } from "./requirement-evidence-map.js";
import type { GradeCall } from "./run-requirement-evidence-grade.js";

/*
 * Grading every pair of a selection's match. One grading call reads a bounded number of pairs, so
 * a job with many requirements used to leave its last requirements unread, and nothing answered
 * them. This splits the map's pairs over as many calls as they need, up to a bound, and merges
 * the answers. A batch that fails grades nothing; when every batch fails the result is undefined,
 * so the selection is marked ungraded. An abort is rethrown.
 */

type Bill = Pick<ModelResponse<JsonObject>, "usage" | "cost">;

/** Calls one selection may spend on grading its matches: room for 28 requirements (#4016). */
export const maximumSelectionGradeCalls = 6;

export interface GradedBatches {
  /** Undefined when no batch answered. */
  readonly answers: readonly RequirementEvidenceGradeAnswer[] | undefined;
  readonly billed?: Bill;
}

function isAbort(error: unknown, signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true || (error instanceof Error && error.name === "AbortError");
}

/** The map's candidates split into maps of at most one call's pairs, in requirement order. */
export function requirementEvidenceMapBatches(
  map: RequirementEvidenceMap,
  size: number = maximumGradedPairs,
): readonly RequirementEvidenceMap[] {
  const batches: RequirementEvidenceMap["entries"][number][][] = [];
  let current: RequirementEvidenceMap["entries"][number][] = [];
  let room = size;
  for (const { requirementId, candidates } of map.entries) {
    let rest = candidates;
    while (rest.length > 0) {
      if (room === 0) {
        batches.push(current);
        current = [];
        room = size;
      }
      current.push({ requirementId, candidates: rest.slice(0, room) });
      const taken = Math.min(room, rest.length);
      rest = rest.slice(taken);
      room -= taken;
    }
  }
  if (current.length > 0) batches.push(current);
  return batches.map((entries) => ({ ...map, entries }));
}

export async function gradeSelectionMatches(request: {
  readonly map: RequirementEvidenceMap;
  readonly requirements: readonly { readonly id: string; readonly text: string }[];
  readonly eligible: Parameters<typeof requirementEvidenceGradeInput>[2];
  readonly call: GradeCall;
  readonly signal?: AbortSignal | undefined;
}): Promise<GradedBatches> {
  const batches = requirementEvidenceMapBatches(request.map).slice(0, maximumSelectionGradeCalls);
  let answers: RequirementEvidenceGradeAnswer[] | undefined;
  let billed: Bill | undefined;
  for (const batch of batches) {
    const input = requirementEvidenceGradeInput(batch, request.requirements, request.eligible);
    if (input === undefined) continue;
    try {
      const response = await request.call({
        systemPrompt: requirementEvidenceGradeSystemPrompt,
        input: JSON.parse(JSON.stringify(input)) as JsonObject,
        outputSchema: requirementEvidenceGradeOutputSchema,
        outputName: "requirement_evidence_grade",
      });
      billed = addBilledUsage(billed, { usage: response.usage, cost: response.cost });
      answers = [...(answers ?? []), ...parseRequirementEvidenceGrades(response.output, input)];
    } catch (error) {
      if (isAbort(error, request.signal)) throw error;
    }
  }
  return billed === undefined ? { answers } : { answers, billed };
}
