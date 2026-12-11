import type { JsonObject, ModelRequest, ModelResponse } from "@draft-loop/providers";
import { describe, expect, it } from "vitest";

import { fairBreadthEntries, selectionBreadthPass } from "./cv-selection-breadth.js";
import {
  applyRequirementEvidenceGrades,
  maximumGradedPairs,
} from "./requirement-evidence-grade.js";
import type { GradeCall } from "./run-requirement-evidence-grade.js";

// Fictional requirements and ledger entry ids only (#3780).
const entries = (count: number) => Array.from({ length: count }, (_, index) => `entry-${index}`);
const critical = (id: string) => ({ id, text: `Fictional need ${id}`, priority: "critical" });

function recordingCall() {
  const requests: Pick<ModelRequest<JsonObject>, "input">[] = [];
  const call: GradeCall = async (request) => {
    requests.push(request);
    return {
      output: { grades: [] },
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      cost: { estimatedUsd: 0.01 },
    } as unknown as ModelResponse<JsonObject>;
  };
  return { call, requests };
}

const perRequirement = (pairs: readonly { requirementId: string }[]) =>
  pairs.reduce<Record<string, number>>((counts, { requirementId }) => {
    counts[requirementId] = (counts[requirementId] ?? 0) + 1;
    return counts;
  }, {});

async function breadthRequest(requirementIds: readonly string[], entryCount: number) {
  const { call, requests } = recordingCall();
  const ids = entries(entryCount);
  const graded = applyRequirementEvidenceGrades(
    { mode: "semantic", chunkCount: 0, entries: [] },
    [],
  );
  await selectionBreadthPass({
    graded,
    usableEntryIds: ids,
    eligible: ids.map((id) => ({ id, text: `Fictional accomplishment ${id}` })) as never,
    requirements: requirementIds.map(critical),
    call,
  });
  return requests;
}

describe("breadth pass budget (#3780)", () => {
  it("gives three equally underserved requirements 32 pairs each, whatever their order", async () => {
    for (const order of [
      ["r-a", "r-b", "r-c"],
      ["r-c", "r-b", "r-a"],
    ]) {
      const requests = await breadthRequest(order, 60);
      expect(requests).toHaveLength(1);
      const pairs = (requests[0]?.input as { pairs: { requirementId: string; chunkId: string }[] })
        .pairs;
      expect(pairs).toHaveLength(maximumGradedPairs);
      expect(perRequirement(pairs)).toEqual({ "r-a": 32, "r-b": 32, "r-c": 32 });
      const keys = pairs.map(({ requirementId, chunkId }) => `${requirementId}/${chunkId}`);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it("leaves a scarce requirement's turns to the others", () => {
    const shared = fairBreadthEntries(
      [
        { requirementId: "r-a", chunkIds: entries(2) },
        { requirementId: "r-b", chunkIds: entries(60) },
      ],
      10,
    );
    expect(
      shared.map(({ requirementId, candidates }) => [requirementId, candidates.length]),
    ).toEqual([
      ["r-a", 2],
      ["r-b", 8],
    ]);
  });

  it("handles no requirements, more requirements than slots and duplicate candidates", () => {
    expect(fairBreadthEntries([], 96)).toEqual([]);
    const many = fairBreadthEntries(
      Array.from({ length: 5 }, (_, index) => ({
        requirementId: `r-${index}`,
        chunkIds: ["entry-0", "entry-0", "entry-1"],
      })),
      3,
    );
    expect(many.map(({ requirementId }) => requirementId)).toEqual(["r-0", "r-1", "r-2"]);
    const repeated = fairBreadthEntries([{ requirementId: "r-a", chunkIds: ["e", "e", "e"] }], 96);
    expect(repeated[0]?.candidates).toHaveLength(1);
  });

  it("never grades an entry the grader cannot read, and keeps the result when the call fails", async () => {
    const ids = entries(4);
    const graded = applyRequirementEvidenceGrades(
      { mode: "semantic", chunkCount: 0, entries: [] },
      [],
    );
    const { call, requests } = recordingCall();
    await selectionBreadthPass({
      graded,
      usableEntryIds: ids,
      eligible: [{ id: "entry-3", text: "Fictional accomplishment" }] as never,
      requirements: [critical("r-a")],
      call,
    });
    const pairs = (requests[0]?.input as { pairs: { chunkId: string }[] }).pairs;
    expect(pairs.map(({ chunkId }) => chunkId)).toEqual(["entry-3"]);
    const failed = await selectionBreadthPass({
      graded,
      usableEntryIds: ids,
      eligible: ids.map((id) => ({ id, text: "Fictional" })) as never,
      requirements: [critical("r-a")],
      call: async () => {
        throw new Error("fictional outage");
      },
    });
    expect(failed.graded).toBe(graded);
    expect(failed.gradedPairs).toBe(0);
    const controller = new AbortController();
    controller.abort();
    await expect(
      selectionBreadthPass({
        graded,
        usableEntryIds: ids,
        eligible: ids.map((id) => ({ id, text: "Fictional" })) as never,
        requirements: [critical("r-a")],
        call: async () => {
          throw Object.assign(new Error("aborted"), { name: "AbortError" });
        },
        signal: controller.signal,
      }),
    ).rejects.toThrow("aborted");
  });
});
