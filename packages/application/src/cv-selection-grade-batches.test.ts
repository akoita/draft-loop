import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import { describe, expect, it } from "vitest";

import {
  gradeSelectionMatches,
  maximumSelectionGradeCalls,
  requirementEvidenceMapBatches,
} from "./cv-selection-grade-batches.js";
import type { RequirementEvidenceMap } from "./requirement-evidence-map.js";
import type { GradeCall } from "./run-requirement-evidence-grade.js";

// Fictional requirements and entries only.
const chunkIds = Array.from({ length: 8 }, (_, index) => `e${index}`);
const eligible = chunkIds.map((id, ordinal) => ({
  id,
  workspaceId: "ledger",
  sourceId: "s1",
  ordinal,
  lineStart: 0,
  lineEnd: 0,
  checksum: "",
  text: `Did ${id}`,
  rank: 0,
}));

function mapOf(requirementCount: number): RequirementEvidenceMap {
  return {
    mode: "keyword",
    chunkCount: chunkIds.length,
    entries: Array.from({ length: requirementCount }, (_, index) => ({
      requirementId: `r${index}`,
      candidates: chunkIds.map((chunkId) => ({ chunkId, origin: "keyword" as const })),
    })),
  } as RequirementEvidenceMap;
}

const requirementsOf = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ id: `r${index}`, text: `Requirement ${index}` }));

describe("grading every pair of a selection's match", () => {
  it("splits pairs over calls without losing or repeating one", () => {
    const batches = requirementEvidenceMapBatches(mapOf(18), 96);
    const pairs = batches.map((batch) =>
      batch.entries.flatMap(({ requirementId, candidates }) =>
        candidates.map(({ chunkId }) => `${requirementId}:${chunkId}`),
      ),
    );
    expect(pairs.map((list) => list.length)).toEqual([96, 48]);
    expect(new Set(pairs.flat()).size).toBe(144);
  });

  it("grades the last requirements too", async () => {
    const seen: string[][] = [];
    const call: GradeCall = async ({ input }) => {
      const pairs = (input as { pairs: { requirementId: string; chunkId: string }[] }).pairs;
      seen.push(pairs.map(({ requirementId }) => requirementId));
      return {
        output: {
          grades: pairs.map((pair) => ({ ...pair, grade: "supports", reason: "States it." })),
        },
        usage: { inputTokens: 10, outputTokens: 5 },
        cost: { estimatedUsd: 0.001 },
      } as unknown as ModelResponse<JsonObject>;
    };
    const result = await gradeSelectionMatches({
      map: mapOf(18),
      requirements: requirementsOf(18),
      eligible,
      call,
    });
    expect(seen).toHaveLength(2);
    expect(result.answers).toHaveLength(144);
    expect(result.answers?.some(({ requirementId }) => requirementId === "r17")).toBe(true);
    expect(result.billed?.usage.inputTokens).toBe(20);
  });

  it("keeps the batches that answered and bounds the calls", async () => {
    let calls = 0;
    const call: GradeCall = async ({ input }) => {
      calls += 1;
      if (calls === 1) throw new Error("provider down");
      const pairs = (input as { pairs: { requirementId: string; chunkId: string }[] }).pairs;
      return {
        output: {
          grades: pairs.map((pair) => ({ ...pair, grade: "supports", reason: "States it." })),
        },
        usage: { inputTokens: 10, outputTokens: 5 },
        cost: { estimatedUsd: 0.001 },
      } as unknown as ModelResponse<JsonObject>;
    };
    const result = await gradeSelectionMatches({
      map: mapOf(80),
      requirements: requirementsOf(80),
      eligible,
      call,
    });
    expect(calls).toBe(maximumSelectionGradeCalls);
    expect(result.answers).toHaveLength(96 * (maximumSelectionGradeCalls - 1));
  });

  it("answers undefined when every call fails", async () => {
    const result = await gradeSelectionMatches({
      map: mapOf(2),
      requirements: requirementsOf(2),
      eligible,
      call: async () => {
        throw new Error("provider down");
      },
    });
    expect(result.answers).toBeUndefined();
    expect(result.billed).toBeUndefined();
  });
});
