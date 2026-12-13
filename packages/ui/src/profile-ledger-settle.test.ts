import { describe, expect, it } from "vitest";
import type { LedgerEntryView } from "./accomplishment-ledger-contract.js";
import {
  ledgerConflictKey,
  ledgerDifferentWorkKey,
  ledgerPartProposal,
  ledgerProposalBatch,
  ledgerSamePartAnswers,
  ledgerSettleBatch,
  readLedgerDifferentWork,
  writeLedgerDifferentWork,
} from "./profile-ledger-settle.js";

// Fictional accomplishments only.
function entry(id: string, part: LedgerEntryView["part"]): LedgerEntryView {
  return {
    id,
    subjectId: "s",
    roleFactIds: [],
    action: { value: `Built the billing export ${id}` },
    part,
    skills: [],
    strength: "activity-only",
  };
}

describe("the suggested part of a question", () => {
  it("takes the person's own answer first, then the evidence's words, then the smaller claim", () => {
    expect(
      ledgerPartProposal({
        entries: [
          entry("a", { value: "owned", stated: true }),
          entry("b", { value: "contributed", quote: "helped with" }),
        ],
      }),
    ).toEqual({ part: "owned", reason: "stated" });
    expect(
      ledgerPartProposal({
        entries: [entry("a", { value: "led", quote: "I led" }), entry("b", { value: "owned" })],
      }),
    ).toEqual({ part: "led", reason: "quoted" });
    expect(
      ledgerPartProposal({
        entries: [entry("a", { value: "owned" }), entry("b", { value: "led" })],
      }),
    ).toEqual({ part: "led", reason: "cautious" });
    expect(
      ledgerPartProposal({
        entries: [
          entry("a", { value: "owned", quote: "I built" }),
          entry("b", { value: "contributed", quote: "helped" }),
        ],
      }),
    ).toEqual({ part: "contributed", reason: "cautious" });
  });

  it("answers every entry of the question with one part", () => {
    const conflict = { entries: [entry("a", { value: "owned" }), entry("b", { value: "led" })] };
    expect(ledgerSamePartAnswers(conflict, "led")).toEqual([
      { kind: "part", entryId: "a", part: "led" },
      { kind: "part", entryId: "b", part: "led" },
    ]);
  });

  it("accepts as many whole questions as one save takes", () => {
    const conflicts = Array.from({ length: 30 }, (_, index) => ({
      entries: [
        entry(`a${index}`, { value: "owned" }),
        entry(`b${index}`, { value: "contributed" }),
      ],
    }));
    const batch = ledgerProposalBatch(conflicts);
    expect(batch.settled).toBe(ledgerSettleBatch / 2);
    expect(batch.corrections).toHaveLength(ledgerSettleBatch);
    expect(batch.corrections[0]).toEqual({ kind: "part", entryId: "a0", part: "contributed" });
  });
});

describe("questions set aside as different work", () => {
  it("names a question by its entries, whatever their order", () => {
    const a = entry("a", { value: "owned" });
    const b = entry("b", { value: "led" });
    expect(ledgerConflictKey({ entries: [b, a] })).toBe(ledgerConflictKey({ entries: [a, b] }));
  });

  it("remembers them on the device and survives a broken store", () => {
    const stored = new Map<string, string>();
    const storage = {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
    };
    expect(readLedgerDifferentWork(storage).size).toBe(0);
    writeLedgerDifferentWork(storage, new Set(["a b"]));
    expect([...readLedgerDifferentWork(storage)]).toEqual(["a b"]);
    stored.set(ledgerDifferentWorkKey, "{not json");
    expect(readLedgerDifferentWork(storage).size).toBe(0);
    expect(readLedgerDifferentWork(undefined).size).toBe(0);
    writeLedgerDifferentWork(undefined, new Set(["x"]));
  });
});
