import type { JsonObject, ModelResponse } from "@draft-loop/providers";

import {
  type GradedRequirementEvidenceMap,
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
 * The selection's breadth pass (#3567). Retrieval rarely links a broad requirement, such as years
 * of engineering or systems design, to an older role's accomplishment, so entries no requirement
 * matched would be cut unread. This sends those entries to one more grading call against the
 * job's critical requirements, within the grader's pair cap, and adds each pair graded as
 * supporting or partly supporting to the map as a graded candidate. A critical requirement no
 * entry supports yet also reads entries retrieved under another requirement (#3781). A failed or empty call adds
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

/**
 * The breadth call's pairs, shared fairly among the critical requirements (#3780). Taking the
 * first pairs in requirement order gave the first requirement every slot it could fill and left a
 * later one with none, so the requirement order decided which need was read. Requirements take
 * turns, ordered by id so the order they arrive in changes nothing, one pair per turn, until the
 * cap is reached or every requirement's candidates are used; a requirement with few candidates
 * leaves its turns to the others. Pairs are distinct and the cap is never passed.
 */
export function fairBreadthEntries(
  requirements: readonly {
    readonly requirementId: string;
    readonly chunkIds: readonly string[];
    /** Lower ranks take their turn first; equal ranks go by id. */
    readonly rank?: number;
  }[],
  cap: number,
): RequirementEvidenceMap["entries"] {
  const queues = [...new Map(requirements.map((entry) => [entry.requirementId, entry])).values()]
    .sort(
      (left, right) =>
        (left.rank ?? 0) - (right.rank ?? 0) ||
        (left.requirementId < right.requirementId
          ? -1
          : left.requirementId > right.requirementId
            ? 1
            : 0),
    )
    .map(({ requirementId, chunkIds }) => ({
      requirementId,
      rest: [...new Set(chunkIds)],
      taken: [] as string[],
    }));
  let room = Math.max(0, cap);
  let progressed = true;
  while (room > 0 && progressed) {
    progressed = false;
    for (const queue of queues) {
      if (room === 0) break;
      const next = queue.rest.shift();
      if (next === undefined) continue;
      queue.taken.push(next);
      room -= 1;
      progressed = true;
    }
  }
  return queues
    .filter(({ taken }) => taken.length > 0)
    .map(({ requirementId, taken }) => ({
      requirementId,
      candidates: taken.map((chunkId) => ({ chunkId, origin: "keyword" as const })),
    }));
}

/** How well the graded map already answers a critical requirement (#3781). */
export type BreadthNeedSupport = "unknown" | "partial" | "supported";

/**
 * The critical requirements the breadth pass serves, each with how well the map answers it:
 * unknown ones (nothing graded as supporting or partly supporting) take their turns first, then
 * partly supported ones, then supported ones. Each carries the pairs it already holds, so none is
 * asked twice.
 */
export function breadthNeeds(
  graded: Pick<GradedRequirementEvidenceMap, "entries">,
  requirements: BreadthPassRequest["requirements"],
): readonly {
  readonly requirementId: string;
  readonly support: BreadthNeedSupport;
  readonly rank: number;
  readonly pairs: ReadonlySet<string>;
}[] {
  const byRequirement = new Map(
    graded.entries.map(({ requirementId, candidates }) => [requirementId, candidates]),
  );
  return requirements
    .filter(({ priority }) => priority === "critical")
    .flatMap(({ id }) => {
      const candidates = byRequirement.get(id) ?? [];
      const support: BreadthNeedSupport = candidates.some(({ grade }) => grade === "supports")
        ? "supported"
        : candidates.some(({ grade }) => grade === "partly-supports")
          ? "partial"
          : "unknown";
      return [
        {
          requirementId: id,
          support,
          rank: support === "unknown" ? 0 : support === "partial" ? 1 : 2,
          pairs: new Set(candidates.map(({ chunkId }) => chunkId)),
        },
      ];
    });
}

export async function selectionBreadthPass(
  request: BreadthPassRequest,
): Promise<BreadthPassResult> {
  const unchanged = { graded: request.graded, gradedPairs: 0 };
  // Only entries the grader can read take a slot, so the fair share is never spent on a pair
  // the grading input would drop.
  const readable = new Set(request.eligible.map(({ id }) => id));
  const usable = request.usableEntryIds.filter((id) => readable.has(id));
  const examined = new Set(
    request.graded.entries.flatMap(({ candidates }) => candidates.map(({ chunkId }) => chunkId)),
  );
  const needs = breadthNeeds(request.graded, request.requirements);
  if (usable.length === 0 || needs.length === 0) return unchanged;
  const breadthMap: RequirementEvidenceMap = {
    mode: request.graded.mode,
    chunkCount: request.graded.chunkCount,
    entries: fairBreadthEntries(
      needs.map(({ requirementId, support, rank, pairs }) => ({
        requirementId,
        rank,
        // An entry no requirement retrieved comes first. An underserved requirement then gives
        // a second look to entries retrieved under another requirement (#3781); a supported one
        // does not. A pair this requirement already holds, graded or not, is never asked again,
        // so a known negative stands.
        chunkIds: [
          ...usable.filter((id) => !examined.has(id)),
          ...(support === "supported"
            ? []
            : usable.filter((id) => examined.has(id) && !pairs.has(id))),
        ],
      })),
      maximumGradedPairs,
    ),
  };
  const asked = new Set(breadthMap.entries.map(({ requirementId }) => requirementId));
  const input = requirementEvidenceGradeInput(
    breadthMap,
    request.requirements.filter(({ id }) => asked.has(id)).map(({ id, text }) => ({ id, text })),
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
