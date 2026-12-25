import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { cvSelectionSchema } from "@draft-loop/schemas/cv-selection";
import { describe, expect, it } from "vitest";

import { computeCvSelection, ledgerCandidatesPerRequirement } from "./cv-selection-compute.js";
import { entryWorthReason } from "./cv-selection-worth.js";
import type { GradeCall } from "./run-requirement-evidence-grade.js";

// Fictional accomplishments, roles and requirements only.
const inferred = <Value extends string>(value: Value) => ({
  basis: "inferred" as const,
  value,
  readsFrom: { entryIds: [] as string[], factIds: ["f"] },
});

function entry(id: string, action: string): AccomplishmentLedgerEntry {
  return {
    id,
    subjectId: "s1",
    roleFactIds: ["r1"],
    action: inferred(action),
    part: inferred("led" as const),
    scale: null,
    outcome: null,
    consequence: null,
    skills: [],
    strength: "activity-only",
  };
}

const ledger = {
  id: "ledger-1",
  version: 2,
  entries: [
    entry("lead", "Led engineering leadership of five engineers"),
    entry("kube", "Ran Kubernetes operations for a payments platform"),
  ],
};

const requirements = [
  { id: "r-lead", text: "Engineering leadership", priority: "critical" as const },
  { id: "r-kube", text: "Kubernetes operations", priority: "medium" as const },
];

const facts = [
  { id: "r1", subjectId: "s1", category: "role" as const, value: "Lead engineer" },
  { id: "d1", subjectId: "s1", category: "date" as const, value: "2021 - present" },
];

const billed = {
  usage: { inputTokens: 100, outputTokens: 20 },
  cost: { estimatedUsd: 0.001 },
};

function answering(grades: JsonObject[]): GradeCall {
  return async () => ({ output: { grades }, ...billed }) as unknown as ModelResponse<JsonObject>;
}

const base = { ledger, requirements, facts, createdAt: "2026-12-06T10:00:00.000Z" };

describe("computeCvSelection", () => {
  it("grades the matches once and chooses tiers in the role frame", async () => {
    const calls: unknown[] = [];
    const grade = answering([
      { requirementId: "r-lead", chunkId: "lead", grade: "supports", reason: "Led a team." },
      { requirementId: "r-kube", chunkId: "kube", grade: "partly-supports", reason: "Ran it." },
    ]);
    const result = await computeCvSelection({
      ...base,
      call: async (request) => {
        calls.push(request.outputName);
        return grade(request);
      },
    });
    expect(calls).toEqual(["requirement_evidence_grade"]);
    expect(cvSelectionSchema.safeParse(result.selection).success).toBe(true);
    expect(result.selection.ledger).toEqual({ id: "ledger-1", version: 2 });
    const tiers = Object.fromEntries(
      result.selection.items.map(({ entryId, tier }) => [entryId, tier]),
    );
    // The role shows two entries at least, so its second one stays (#4020).
    expect(tiers).toEqual({ lead: "must-include", kube: "should-include" });
    expect(result.selection.roles.map(({ subjectId }) => subjectId)).toEqual(["s1"]);
    expect(result.billed).toEqual(billed);
  });

  it("offers the grader 20 entries per requirement, not the evidence map's 8 (#4016)", async () => {
    const pairs: number[] = [];
    await computeCvSelection({
      ...base,
      requirements: [{ id: "r-kube", text: "Kubernetes operations", priority: "medium" }],
      ledger: {
        ...ledger,
        entries: Array.from({ length: 25 }, (_, index) =>
          entry(`kube-${index}`, `Ran Kubernetes operations for platform ${index}`),
        ),
      },
      call: async (request) => {
        pairs.push((request.input.pairs as unknown[]).length);
        return answering([])(request);
      },
    });
    expect(pairs[0]).toBe(ledgerCandidatesPerRequirement);
    expect(ledgerCandidatesPerRequirement).toBe(20);
  });

  it("grades unmatched entries against critical requirements once more (#3567)", async () => {
    const inputs: JsonObject[] = [];
    const result = await computeCvSelection({
      ...base,
      ledger: {
        ...ledger,
        entries: [...ledger.entries, entry("legacy", "Rebuilt a settlement engine")],
      },
      call: async (request) => {
        inputs.push(request.input);
        const breadth = inputs.length === 2;
        return {
          output: {
            grades: breadth
              ? [
                  {
                    requirementId: "r-lead",
                    chunkId: "legacy",
                    grade: "supports",
                    reason: "Led it.",
                  },
                ]
              : [{ requirementId: "r-lead", chunkId: "lead", grade: "supports", reason: "Led." }],
          },
          ...billed,
        } as unknown as ModelResponse<JsonObject>;
      },
    });
    expect(inputs).toHaveLength(2);
    expect(inputs[1]).toMatchObject({
      requirements: [{ id: "r-lead" }],
      pairs: [{ requirementId: "r-lead", chunkId: "legacy" }],
    });
    const legacy = result.selection.items.find(({ entryId }) => entryId === "legacy");
    expect(legacy?.tier).toBe("must-include");
    expect(result.billed?.usage.inputTokens).toBe(200);
  });

  it("adds nothing from a failed breadth call", async () => {
    let call = 0;
    const result = await computeCvSelection({
      ...base,
      ledger: {
        ...ledger,
        entries: [...ledger.entries, entry("legacy", "Rebuilt a settlement engine")],
      },
      call: async (request) => {
        call += 1;
        if (call === 2) throw new Error("provider down");
        return answering([])(request);
      },
    });
    const legacy = result.selection.items.find(({ entryId }) => entryId === "legacy");
    // Its job has a free place, so it stays, but nothing says it answers a requirement.
    expect(legacy?.answers).toEqual([]);
    expect(legacy?.reason).toBe(entryWorthReason);
  });

  it("still selects, ungraded, when the grading call fails", async () => {
    const result = await computeCvSelection({
      ...base,
      call: async () => {
        throw new Error("provider down");
      },
    });
    expect(result.billed).toBeUndefined();
    const lead = result.selection.items.find(({ entryId }) => entryId === "lead");
    expect(lead?.tier).toBe("should-include");
    expect(lead?.reason).toMatch(/not graded|grading/iu);
  });

  it("rethrows an abort", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      computeCvSelection({
        ...base,
        signal: controller.signal,
        call: async () => {
          throw new Error("aborted");
        },
      }),
    ).rejects.toThrow();
  });
});
