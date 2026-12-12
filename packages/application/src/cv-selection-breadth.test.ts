import type { JsonObject, ModelRequest, ModelResponse } from "@draft-loop/providers";
import { describe, expect, it } from "vitest";

import { breadthNeeds, fairBreadthEntries, selectionBreadthPass } from "./cv-selection-breadth.js";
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
      const pairs =
        (requests[0]?.input as { pairs: { requirementId: string; chunkId: string }[] } | undefined)
          ?.pairs ?? [];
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
    const pairs = (requests[0]?.input as { pairs: { chunkId: string }[] } | undefined)?.pairs ?? [];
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

describe("a second look for an uncovered requirement (#3781)", () => {
  // A fictional warehouse scheduling accomplishment retrieved for teamwork only.
  const teamwork = { id: "r-teamwork", text: "Teamwork", priority: "critical" };
  const reliability = { id: "r-reliability", text: "Reliability", priority: "critical" };
  const mapWith = (reliabilityCandidates: { chunkId: string; grade?: string }[]) =>
    applyRequirementEvidenceGrades(
      {
        mode: "semantic",
        chunkCount: 3,
        entries: [
          { requirementId: "r-teamwork", candidates: [{ chunkId: "e-sched", origin: "semantic" }] },
          {
            requirementId: "r-reliability",
            candidates: reliabilityCandidates.map(({ chunkId }) => ({
              chunkId,
              origin: "semantic" as const,
            })),
          },
        ],
      },
      [
        {
          requirementId: "r-teamwork",
          chunkId: "e-sched",
          grade: "supports",
          reason: "Fictional.",
        },
        ...reliabilityCandidates.flatMap(({ chunkId, grade }) =>
          grade === undefined
            ? []
            : [{ requirementId: "r-reliability", chunkId, grade, reason: "Fictional." } as never],
        ),
      ],
    );
  const eligible = ["e-sched", "e-new", "e-hidden"].map((id) => ({ id, text: `Fictional ${id}` }));

  async function askedPairs(graded: ReturnType<typeof mapWith>, usable = ["e-sched", "e-new"]) {
    const { call, requests } = recordingCall();
    await selectionBreadthPass({
      graded,
      usableEntryIds: usable,
      eligible: eligible as never,
      requirements: [teamwork, reliability],
      call,
    });
    const pairs =
      (requests[0]?.input as { pairs?: { requirementId: string; chunkId: string }[] } | undefined)
        ?.pairs ?? [];
    return pairs.map(({ requirementId, chunkId }) => `${requirementId}/${chunkId}`);
  }

  it("sends the scheduling entry to the reliability grader even though teamwork retrieved it", async () => {
    const pairs = await askedPairs(mapWith([]));
    expect(pairs).toContain("r-reliability/e-sched");
    // Unexamined evidence comes first, and the supported teamwork need gets no second look.
    expect(pairs.indexOf("r-reliability/e-new")).toBeLessThan(
      pairs.indexOf("r-reliability/e-sched"),
    );
    expect(pairs).not.toContain("r-teamwork/e-sched");
  });

  it("respects a known negative for the same pair and never repeats a judgement", async () => {
    const pairs = await askedPairs(mapWith([{ chunkId: "e-sched", grade: "does-not-support" }]));
    expect(pairs).not.toContain("r-reliability/e-sched");
    expect(pairs).toContain("r-reliability/e-new");
  });

  it("tells unknown, partial and supported needs apart and serves the unknown first", () => {
    const needs = breadthNeeds(mapWith([{ chunkId: "e-new", grade: "partly-supports" }]), [
      teamwork,
      reliability,
      { id: "r-cost", text: "Cost control", priority: "critical" },
      { id: "r-nice", text: "Nice to have", priority: "medium" },
    ]);
    expect(needs.map(({ requirementId, support }) => [requirementId, support])).toEqual([
      ["r-teamwork", "supported"],
      ["r-reliability", "partial"],
      ["r-cost", "unknown"],
    ]);
    const first = fairBreadthEntries(
      needs.map(({ requirementId, rank }) => ({ requirementId, rank, chunkIds: ["e-x"] })),
      1,
    );
    expect(first.map(({ requirementId }) => requirementId)).toEqual(["r-cost"]);
  });

  it("gives no second look when every critical need is supported", async () => {
    const pairs = await askedPairs(mapWith([{ chunkId: "e-new", grade: "supports" }]), ["e-sched"]);
    expect(pairs).toEqual([]);
  });

  it("never brings back an entry that is excluded or interview-only", async () => {
    // e-hidden is readable text but not usable on the CV, so it never takes a slot.
    const pairs = await askedPairs(mapWith([]), ["e-sched", "e-new"]);
    expect(pairs.some((pair) => pair.endsWith("/e-hidden"))).toBe(false);
  });
});
