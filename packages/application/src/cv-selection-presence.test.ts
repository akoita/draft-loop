import { describe, expect, it } from "vitest";

import {
  entriesCarriedByDraft,
  entryPresenceInDraft,
  entryStatedBy,
} from "./cv-selection-presence.js";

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

describe("entryPresenceInDraft (#3783)", () => {
  const inventory = {
    id: "inventory",
    role: "Operations analyst, Northwind",
    action: quoted(
      "Automated monthly inventory checks across 12 warehouses",
      "Automated monthly inventory checks across 12 warehouses",
    ),
  };
  const audit = {
    id: "audit",
    role: "Operations analyst, Northwind",
    action: quoted(
      "Prepared the yearly stock audit with the finance team",
      "Automated monthly inventory checks across 12 warehouses",
    ),
  };
  const other = {
    id: "other",
    role: "Store manager, Fabrikam",
    action: { basis: "inferred", value: "Trained seasonal staff", readsFrom: {} } as never,
  };
  const all = [inventory, audit, other];
  const excerpt =
    "At Northwind I automated monthly inventory checks across 12 warehouses and prepared the yearly stock audit.";

  function shaped(
    blocks: { readonly text: string; readonly type?: string; readonly cites?: boolean }[],
    kind = "experience",
  ) {
    return {
      sections: [
        { id: "s", kind, blocks: blocks.map((block, index) => ({ id: `b${index}`, ...block })) },
      ],
      claims: blocks.flatMap((block, index) =>
        block.cites === false ? [] : [{ blockId: `b${index}`, evidence: [{ excerpt }] }],
      ),
    };
  }
  const presence = (blocks: Parameters<typeof shaped>[0], kind?: string) =>
    entryPresenceInDraft(all, shaped(blocks, kind)).get("inventory");

  it("verifies an exact, cited statement", () => {
    expect(presence([{ text: "Automated monthly inventory checks across 12 warehouses." }])).toBe(
      "verified",
    );
  });

  it("verifies a shorter cited description that keeps the number", () => {
    expect(presence([{ text: "Automated inventory checks for 12 sites every month." }])).toBe(
      "verified",
    );
  });

  it("calls matching words without a citation possible, not verified", () => {
    expect(
      presence([
        { text: "Automated monthly inventory checks across 12 warehouses.", cites: false },
      ]),
    ).toBe("possible");
  });

  it("does not verify a paraphrase that leaves out the action's number", () => {
    expect(presence([{ text: "Automated the monthly inventory checks of the warehouses." }])).toBe(
      "possible",
    );
  });

  it("gives a negated statement no credit, cited or not", () => {
    expect(
      presence([{ text: "Never automated monthly inventory checks across 12 warehouses." }]),
    ).toBe("absent");
    const carried = entriesCarriedByDraft(
      all,
      shaped([{ text: "Did not automate monthly inventory checks across 12 warehouses." }]),
    );
    expect(carried.has("inventory")).toBe(false);
  });

  it("does not read a negation elsewhere in the block as a denial", () => {
    expect(
      presence([
        {
          text: "Automated monthly inventory checks across 12 warehouses, so a count never ran late.",
        },
      ]),
    ).toBe("verified");
    expect(
      presence([{ text: "Automated not only monthly inventory checks across 12 warehouses." }]),
    ).toBe("verified");
  });

  it("gives the same words under another role's header line no credit", () => {
    const blocks = [
      { text: "Store manager | Fabrikam | 2015 to 2018", type: "paragraph" },
      { text: "Automated monthly inventory checks across 12 warehouses.", type: "bullet" },
    ];
    expect(presence(blocks)).toBe("absent");
    const own = [{ text: "Operations analyst | Northwind | 2019 to 2023", type: "paragraph" }];
    expect(presence([...own, ...blocks.slice(1)])).toBe("verified");
  });

  it("leaves a cited translation unresolved and does not count it as carried", () => {
    const blocks = [{ text: "Automatisation des contrôles mensuels des stocks de 12 entrepôts." }];
    expect(presence(blocks)).toBe("unresolved");
    expect(entriesCarriedByDraft(all, shaped(blocks)).size).toBe(0);
  });

  it("does not let two accomplishments that share a quote prove each other", () => {
    const found = entryPresenceInDraft(
      all,
      shaped([{ text: "Automated monthly inventory checks across 12 warehouses." }]),
    );
    expect(found.get("inventory")).toBe("verified");
    expect(found.get("audit")).toBe("unresolved");
    expect(found.get("other")).toBe("absent");
  });

  it("ignores header and skills sections", () => {
    const blocks = [{ text: "Automated monthly inventory checks across 12 warehouses." }];
    expect(presence(blocks, "skills")).toBe("absent");
    expect(presence(blocks, "header")).toBe("absent");
  });
});
