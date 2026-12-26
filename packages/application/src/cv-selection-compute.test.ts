import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { cvSelectionSchema } from "@draft-loop/schemas/cv-selection";
import { describe, expect, it } from "vitest";

import { computeCvSelection } from "./cv-selection-compute.js";
import { uncheckedReason } from "./cv-selection-tiers.js";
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

type Answer = readonly [supports: readonly string[], partlySupports?: readonly string[]];
type Asked = readonly { readonly id: string; readonly text: string }[];

/** Answers each accomplishment by the first words of its text; one with no answer gets no row. */
function answering(answers: Readonly<Record<string, Answer>>): GradeCall {
  return async ({ input }) => {
    const asked = input.accomplishments as unknown as Asked;
    const rows = asked.flatMap(({ id, text }) => {
      const answer = Object.entries(answers).find(([start]) => text.startsWith(start))?.[1];
      return answer === undefined
        ? []
        : [{ id, supports: answer[0], partlySupports: answer[1] ?? [] }];
    });
    return { output: { rows }, ...billed } as unknown as ModelResponse<JsonObject>;
  };
}

const base = { ledger, requirements, facts, createdAt: "2026-12-06T10:00:00.000Z" };

describe("computeCvSelection", () => {
  it("checks the whole list in two readings and chooses tiers in the role frame", async () => {
    const calls: unknown[] = [];
    const check = answering({ Led: [["r1"]], Ran: [[], ["r2"]] });
    const result = await computeCvSelection({
      ...base,
      call: async (request) => {
        calls.push(request.outputName);
        return check(request);
      },
    });
    expect(calls).toEqual(["accomplishment_job_check", "accomplishment_job_check"]);
    expect(result.selection.uncheckedEntryIds).toEqual([]);
    expect(cvSelectionSchema.safeParse(result.selection).success).toBe(true);
    expect(result.selection.ledger).toEqual({ id: "ledger-1", version: 2 });
    const tiers = Object.fromEntries(
      result.selection.items.map(({ entryId, tier }) => [entryId, tier]),
    );
    // The role shows two entries at least, so its second one stays (#4020).
    expect(tiers).toEqual({ lead: "must-include", kube: "should-include" });
    expect(result.selection.roles.map(({ subjectId }) => subjectId)).toEqual(["s1"]);
    expect(result.billed).toMatchObject({
      usage: { inputTokens: 200, outputTokens: 40 },
      cost: { estimatedUsd: 0.002 },
    });
  });

  it("reads an entry that shares no word with the job (#4102)", async () => {
    const legacy = entry("legacy", "Rebuilt a settlement engine");
    const result = await computeCvSelection({
      ...base,
      ledger: { ...ledger, entries: [...ledger.entries, legacy] },
      call: answering({ Led: [[]], Ran: [[]], Rebuilt: [["r1"]] }),
    });
    const item = result.selection.items.find(({ entryId }) => entryId === "legacy");
    expect(item?.tier).toBe("must-include");
  });

  it("records an entry no call answered for, and never as a negative verdict (#4102)", async () => {
    const elsewhere = { ...entry("legacy", "Rebuilt a settlement engine"), subjectId: "p1" };
    const result = await computeCvSelection({
      ...base,
      ledger: { ...ledger, entries: [...ledger.entries, elsewhere] },
      call: answering({ Led: [["r1"]], Ran: [[]] }),
    });
    expect(result.selection.uncheckedEntryIds).toEqual(["legacy"]);
    const item = result.selection.items.find(({ entryId }) => entryId === "legacy");
    expect(item).toMatchObject({ tier: "cut", answers: [], reason: uncheckedReason });
    // The entry is asked once more, and all three calls are billed.
    expect(result.billed?.usage.inputTokens).toBe(300);
  });

  it("never sends an entry the candidate keeps for interviews", async () => {
    const texts: string[] = [];
    const hidden: AccomplishmentLedgerEntry = {
      ...entry("hidden", "Settled a dispute with a supplier"),
      review: { usage: "interview-only" } as AccomplishmentLedgerEntry["review"],
    };
    await computeCvSelection({
      ...base,
      ledger: { ...ledger, entries: [...ledger.entries, hidden] },
      call: async (request) => {
        texts.push(...(request.input.accomplishments as unknown as Asked).map(({ text }) => text));
        return answering({ Led: [[]], Ran: [[]] })(request);
      },
    });
    expect(new Set(texts).size).toBe(2);
    expect(texts.join(" ")).not.toContain("Settled");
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
