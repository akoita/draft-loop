import { describe, expect, it } from "vitest";

import { entriesCarriedByDraft, entryStatedBy } from "./cv-selection-presence.js";

// Fictional accomplishments, evidence and drafts only.
const chunk =
  "Northwind 2019-2023. Designed the payment ledger service handling card settlements. Migrated the reporting warehouse to columnar storage. Mentored four junior engineers.";

const quoted = (value: string, excerpt: string) =>
  ({ basis: "quoted", value, excerpt, source: {} }) as never;

const entries = [
  {
    id: "ledger",
    action: quoted(
      "Designed the payment ledger service handling card settlements",
      "Designed the payment ledger service handling card settlements",
    ),
  },
  {
    id: "warehouse",
    action: quoted(
      "Migrated the reporting warehouse to columnar storage",
      "Migrated the reporting warehouse to columnar storage",
    ),
  },
  {
    id: "mentor",
    action: { basis: "inferred", value: "Mentored four junior engineers", readsFrom: {} } as never,
  },
];

function draft(blocks: { readonly text: string; readonly kind?: string }[]) {
  return {
    sections: blocks.map((block, index) => ({
      id: `s${index}`,
      kind: block.kind ?? "experience",
      blocks: [{ id: `b${index}`, text: block.text }],
    })),
    claims: blocks.map((_, index) => ({ blockId: `b${index}`, evidence: [{ excerpt: chunk }] })),
  };
}

describe("entriesCarriedByDraft", () => {
  it("counts a block holding most of an entry's words", () => {
    const carried = entriesCarriedByDraft(
      entries,
      draft([{ text: "Designed a payment ledger service for card settlements at scale." }]),
    );
    expect([...carried]).toEqual(["ledger"]);
  });

  it("does not count the other accomplishments of a shared cited chunk", () => {
    const carried = entriesCarriedByDraft(
      entries,
      draft([{ text: "Led the payment platform's settlement work." }]),
    );
    expect(carried.has("warehouse")).toBe(false);
    expect(carried.has("mentor")).toBe(false);
  });

  it("counts a reworded block that cites the entry's own excerpt", () => {
    const carried = entriesCarriedByDraft(
      entries,
      draft([{ text: "Moved the reporting stack onto a columnar warehouse, halving query time." }]),
    );
    expect(carried.has("warehouse")).toBe(true);
  });

  it("ignores skills and header sections", () => {
    const carried = entriesCarriedByDraft(
      entries,
      draft([{ text: "Mentored four junior engineers", kind: "skills" }]),
    );
    expect(carried.size).toBe(0);
  });
});

describe("entryStatedBy (#3581)", () => {
  it("names the entry whose action the text states, or none", () => {
    expect(
      entryStatedBy("Migrated the reporting warehouse to columnar storage in 2021", entries),
    ).toBe("warehouse");
    expect(entryStatedBy("Mentored four junior engineers", entries)).toBe("mentor");
    expect(entryStatedBy("Ran the office party", entries)).toBeUndefined();
  });
});
