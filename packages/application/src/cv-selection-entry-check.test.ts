import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import { describe, expect, it } from "vitest";

import {
  checkEntriesAgainstJob,
  entriesPerCheckCall,
  entryCheckMap,
  maximumEntryCheckGroups,
} from "./cv-selection-entry-check.js";
import type { GradeCall } from "./run-requirement-evidence-grade.js";

// Fictional accomplishments and requirements only.
const requirements = [
  { id: "requirement-search", text: "Hybrid search" },
  { id: "requirement-safety", text: "Care for security" },
];
const entries = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `entry-${index}`,
    text: `Did task ${index}`,
  }));

type Asked = { readonly id: string; readonly text: string };
const askedIn = (input: JsonObject) => input.accomplishments as unknown as readonly Asked[];
const respond = (rows: readonly unknown[]) =>
  ({
    output: { rows },
    usage: { inputTokens: 100, outputTokens: 20 },
    cost: { estimatedUsd: 0.001 },
  }) as unknown as ModelResponse<JsonObject>;
const none = ({ id }: Asked) => ({ id, supports: [], partlySupports: [] });

describe("checking every accomplishment against the whole job (#4102)", () => {
  it("reads every entry twice, with every requirement, over as many calls as needed", async () => {
    const read: string[] = [];
    const call: GradeCall = async ({ input }) => {
      expect(input.requirements).toHaveLength(2);
      read.push(...askedIn(input).map(({ text }) => text));
      return respond(askedIn(input).map(none));
    };
    const all = entries(entriesPerCheckCall * 2 + 5);
    const result = await checkEntriesAgainstJob({ entries: all, requirements, call });
    expect(read.toSorted()).toEqual(all.flatMap(({ text }) => [text, text]).toSorted());
    expect(result.checked.size).toBe(all.length);
    expect(result.billed?.usage.inputTokens).toBe(600);
  });

  it("combines two readings that differ (#4112)", async () => {
    const both = [...requirements, { id: "requirement-agents", text: "Agents" }];
    const readings = [
      { id: "a1", supports: ["r1", "r2"], partlySupports: ["r3"] },
      { id: "a1", supports: ["r1"], partlySupports: ["r3"] },
      { id: "a1", supports: ["r3"], partlySupports: ["r1"] },
      { id: "a1", supports: [], partlySupports: [] },
    ];
    const check = async (first: number, second: number) => {
      const left = [readings[first], readings[second]];
      const { checked } = await checkEntriesAgainstJob({
        entries: entries(1),
        requirements: both,
        call: async () => respond([left.shift()]),
      });
      return Object.fromEntries(checked.get("entry-0") ?? []);
    };
    // One reading alone counts in part; a full one the other backs in part stays full.
    expect(await check(0, 1)).toEqual({
      "requirement-search": "supports",
      "requirement-safety": "partly-supports",
      "requirement-agents": "partly-supports",
    });
    expect(await check(1, 2)).toEqual({
      "requirement-search": "supports",
      "requirement-agents": "supports",
    });
    expect(await check(3, 3)).toEqual({});
  });

  it("keeps the one reading it has when the other fails", async () => {
    let calls = 0;
    const { checked } = await checkEntriesAgainstJob({
      entries: entries(1),
      requirements,
      call: async () => {
        calls += 1;
        if (calls === 1) throw new Error("provider down");
        return respond([{ id: "a1", supports: ["r1"], partlySupports: [] }]);
      },
    });
    expect([...(checked.get("entry-0") ?? [])]).toEqual([["requirement-search", "supports"]]);
    expect(calls).toBe(2);
  });

  it("has room for the largest list a ledger may hold", () => {
    expect(entriesPerCheckCall * maximumEntryCheckGroups).toBeGreaterThanOrEqual(1_000);
  });

  it("maps the answers back to ids and keeps the weaker of two readings", async () => {
    const { checked } = await checkEntriesAgainstJob({
      entries: entries(2),
      requirements,
      call: async () =>
        respond([
          { id: "a1", supports: ["r1", "r2", "r9"], partlySupports: ["r2"] },
          { id: "a2", supports: [], partlySupports: [] },
          { id: "a7", supports: ["r1"], partlySupports: [] },
        ]),
    });
    expect([...(checked.get("entry-0") ?? [])]).toEqual([
      ["requirement-search", "supports"],
      ["requirement-safety", "partly-supports"],
    ]);
    expect(checked.get("entry-1")?.size).toBe(0);
    expect(checked.size).toBe(2);
  });

  it("asks once more for an entry with no single answer, then leaves it unread", async () => {
    const asked: string[][] = [];
    const { checked } = await checkEntriesAgainstJob({
      entries: entries(4),
      requirements,
      call: async ({ input }) => {
        asked.push(askedIn(input).map(({ text }) => text));
        const [first, second, third] = askedIn(input);
        return respond(
          asked.length <= 2
            ? [
                none(first as Asked),
                none(second as Asked),
                none(second as Asked),
                { id: third?.id },
              ]
            : [none(first as Asked)],
        );
      },
    });
    expect(asked[2]).toEqual(["Did task 1", "Did task 2", "Did task 3"]);
    expect(asked).toHaveLength(3);
    expect([...checked.keys()]).toEqual(["entry-0", "entry-1"]);
  });

  it("leaves a failed call's entries unread and rethrows an abort", async () => {
    let calls = 0;
    const failing: GradeCall = async () => {
      calls += 1;
      throw new Error("provider down");
    };
    const result = await checkEntriesAgainstJob({
      entries: entries(3),
      requirements,
      call: failing,
    });
    expect(result).toEqual({ checked: new Map() });
    expect(calls).toBe(2);
    const controller = new AbortController();
    controller.abort();
    await expect(
      checkEntriesAgainstJob({
        entries: entries(3),
        requirements,
        call: failing,
        signal: controller.signal,
      }),
    ).rejects.toThrow();
  });

  it("grades what was read and lets retrieval stand in only for what was not", () => {
    const checked = new Map([["read", new Map([["requirement-search", "supports" as const]])]]);
    const candidate = (chunkId: string) => ({ chunkId, origin: "keyword" as const });
    const map = entryCheckMap({ checked }, requirements, {
      entries: [
        { requirementId: "requirement-search", candidates: ["read", "unread"].map(candidate) },
        {
          requirementId: "requirement-safety",
          candidates: ["read", "read", "read", "unread"].map(candidate),
        },
      ],
    });
    expect(map.grading).toMatchObject({ status: "graded", completeness: "partial" });
    expect(
      map.entries.map(({ candidates }) => candidates.map((c) => [c.chunkId, c.grade])),
    ).toEqual([
      [
        ["unread", undefined],
        ["read", "supports"],
      ],
      [["read", "does-not-support"]],
    ]);
    expect(entryCheckMap({ checked: new Map() }, requirements, map).grading.status).toBe("failed");
    expect(entryCheckMap({ checked }, requirements, undefined).grading.completeness).toBe(
      "complete",
    );
  });
});
