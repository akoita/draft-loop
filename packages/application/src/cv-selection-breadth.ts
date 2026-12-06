import type { JsonObject, ModelResponse } from "@draft-loop/providers";

import {
  type GradedRequirementEvidenceMap,
  parseRequirementEvidenceGrades,
  type RequirementEvidenceGradeAnswer,
  requirementEvidenceGradeInput,
  requirementEvidenceGradeOutputSchema,
  requirementEvidenceGradeSystemPrompt,
} from "./requirement-evidence-grade.js";
import type { RequirementEvidenceMap } from "./requirement-evidence-map.js";
import type { GradeCall } from "./run-requirement-evidence-grade.js";

/*
 * The selection's breadth pass (#3567). Retrieval rarely links a broad requirement, such as years
 * of engineering or systems design, to an older role's accomplishment, so entries no requirement
 * matched would be cut unread. This sends those entries to one more grading call against the
 * job's critical requirements, within the grader's pair cap, and adds each pair graded as
 * supporting or partly supporting to the map as a graded candidate. A failed or empty call adds
 * nothing, so an unread entry is never promoted; an abort is rethrown.
 */

type Bill = Pick<ModelResponse<JsonObject>, "usage" | "cost">;

export interface BreadthPassRequest {
  readonly graded: GradedRequirementEvidenceMap;
  readonly usableEntryIds: readonly string[];
  readonly eligible: Parameters<typeof requirementEvidenceGradeInput>[2];
  readonly requirements: readonly {
    readonly id: string;
    readonly text: string;
    readonly priority: string;
  }[];
  readonly call: GradeCall;
  readonly signal?: AbortSignal | undefined;
}

export interface BreadthPassResult {
  readonly graded: GradedRequirementEvidenceMap;
  readonly billed?: Bill;
  /** Pairs the breadth call graded; 0 when no call was made or it failed. */
  readonly gradedPairs: number;
}

function isAbort(error: unknown, signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true || (error instanceof Error && error.name === "AbortError");
}

export async function selectionBreadthPass(
  request: BreadthPassRequest,
): Promise<BreadthPassResult> {
  const unchanged = { graded: request.graded, gradedPairs: 0 };
  const matched = new Set(
    request.graded.entries.flatMap(({ candidates }) => candidates.map(({ chunkId }) => chunkId)),
  );
  const unmatched = request.usableEntryIds.filter((id) => !matched.has(id));
  const critical = request.requirements.filter(({ priority }) => priority === "critical");
  if (unmatched.length === 0 || critical.length === 0) return unchanged;
  const breadthMap: RequirementEvidenceMap = {
    mode: request.graded.mode,
    chunkCount: request.graded.chunkCount,
    entries: critical.map(({ id }) => ({
      requirementId: id,
      candidates: unmatched.map((chunkId) => ({ chunkId, origin: "keyword" as const })),
    })),
  };
  const input = requirementEvidenceGradeInput(
    breadthMap,
    critical.map(({ id, text }) => ({ id, text })),
    request.eligible,
  );
  if (input === undefined) return unchanged;
  let response: ModelResponse<JsonObject>;
  try {
    response = await request.call({
      systemPrompt: requirementEvidenceGradeSystemPrompt,
      input: JSON.parse(JSON.stringify(input)) as JsonObject,
      outputSchema: requirementEvidenceGradeOutputSchema,
      outputName: "requirement_evidence_grade",
    });
  } catch (error) {
    if (isAbort(error, request.signal)) throw error;
    return unchanged;
  }
  const billed = { usage: response.usage, cost: response.cost };
  const answers = parseRequirementEvidenceGrades(response.output, input);
  const added = new Map<string, RequirementEvidenceGradeAnswer[]>();
  for (const answer of answers) {
    if (answer.grade === "does-not-support") continue;
    added.set(answer.requirementId, [...(added.get(answer.requirementId) ?? []), answer]);
  }
  const graded: GradedRequirementEvidenceMap = Object.freeze({
    ...request.graded,
    grading: Object.freeze({
      ...request.graded.grading,
      gradedPairs: request.graded.grading.gradedPairs + answers.length,
    }),
    entries: request.graded.entries.map(({ requirementId, candidates }) => ({
      requirementId,
      candidates: [
        ...candidates,
        ...(added.get(requirementId) ?? []).map(({ chunkId, grade, reason }) => ({
          chunkId,
          origin: "keyword" as const,
          grade,
          reason,
        })),
      ],
    })),
  });
  return { graded, billed, gradedPairs: answers.length };
}
