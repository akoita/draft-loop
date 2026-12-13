import { describe, expect, it, vi } from "vitest";

import {
  findLedgerContradictions,
  ledgerContradictionLines,
  ledgerContradictionsOf,
  maximumLedgerContradictions,
} from "./ledger-contradictions.js";

// Fictional accomplishments only.
const inferred = (value: string) => ({ basis: "inferred", value, readsFrom: { factIds: ["f"] } });
const entry = (id: string, action: string, extra: Record<string, unknown> = {}) =>
  ({
    id,
    subjectId: "s",
    roleFactIds: [],
    action: inferred(action),
    part: inferred("owned"),
    scale: null,
    outcome: null,
    consequence: null,
    skills: [],
    strength: "activity-only",
    ...extra,
  }) as never;

const entries = [
  entry("a", "Built a batch administration interface"),
  entry("b", "Evolved the operators' back office", { part: inferred("contributed") }),
  entry("c", "Ran the on-call rota", { review: { wrong: true, reviewedAt: "2026-01-01" } }),
];

describe("ledgerContradictionLines", () => {
  it("sends one compact line per entry and leaves out entries marked wrong", () => {
    expect(ledgerContradictionLines(entries)).toEqual([
      { id: "a", role: "s", did: "Built a batch administration interface", part: "owned" },
      { id: "b", role: "s", did: "Evolved the operators' back office", part: "contributed" },
    ]);
  });
});

describe("ledgerContradictionsOf", () => {
  const ids = new Set(["a", "b", "d"]);
  it("keeps well-formed groups over known entries, once each", () => {
    const output = {
      contradictions: [
        { entry_ids: ["a", "b", "zz"], kinds: ["part", "other"], question: " Built or evolved? " },
        { entry_ids: ["b", "a"], kinds: ["part"], question: "Again?" },
        { entry_ids: ["a"], kinds: ["part"], question: "One entry" },
        { entry_ids: ["a", "d"], kinds: [], question: "No kind" },
        { entry_ids: ["a", "d"], kinds: ["figure"], question: "" },
        "junk",
      ],
    };
    expect(ledgerContradictionsOf(output, ids)).toEqual([
      { entryIds: ["a", "b"], kinds: ["part"], question: "Built or evolved?" },
    ]);
    expect(ledgerContradictionsOf(null, ids)).toEqual([]);
  });

  it("returns at most the maximum number of groups", () => {
    const many = new Set(Array.from({ length: 200 }, (_, index) => `e${index}`));
    const output = {
      contradictions: Array.from({ length: 90 }, (_, index) => ({
        entry_ids: [`e${index}`, `e${index + 100}`],
        kinds: ["date"],
        question: "Which?",
      })),
    };
    expect(ledgerContradictionsOf(output, many)).toHaveLength(maximumLedgerContradictions);
  });
});

describe("findLedgerContradictions", () => {
  const options = (execute: ReturnType<typeof vi.fn>) => ({
    executor: { execute } as never,
    model: { company: "anthropic", modelId: "m", role: "author" } as never,
    dataPolicy: {} as never,
    contextId: "profile-1",
  });

  it("makes one call over the lines and returns the groups", async () => {
    const execute = vi.fn(async (_request: unknown) => ({
      output: { contradictions: [{ entry_ids: ["a", "b"], kinds: ["part"], question: "Which?" }] },
    }));
    const result = await findLedgerContradictions(options(execute), entries);
    expect(result).toEqual({
      contradictions: [{ entryIds: ["a", "b"], kinds: ["part"], question: "Which?" }],
      checkedEntries: 2,
    });
    expect(execute).toHaveBeenCalledTimes(1);
    const request = execute.mock.calls[0]?.[0] as unknown as { input: { entries: unknown[] } };
    expect(request.input.entries).toHaveLength(2);
  });

  it("makes no call for a ledger with fewer than two lines", async () => {
    const execute = vi.fn();
    expect(await findLedgerContradictions(options(execute), entries.slice(0, 1))).toEqual({
      contradictions: [],
      checkedEntries: 1,
    });
    expect(execute).not.toHaveBeenCalled();
  });
});
