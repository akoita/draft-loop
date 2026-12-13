import { describe, expect, it } from "vitest";

import { searchLedgerGroups } from "./profile-ledger-search.js";

// Fictional accomplishments only.
const field = (value: string) => ({ basis: "inferred", value }) as never;
const entry = (id: string, action: string, outcome?: string) =>
  ({
    id,
    subjectId: "s",
    roleFactIds: [],
    action: field(action),
    part: field("led"),
    ...(outcome === undefined ? {} : { outcome: field(outcome) }),
    skills: [field("Postgres")],
    strength: "activity-only",
  }) as never;

const groups = [
  {
    subjectId: "a",
    title: "Lead engineer · Northwind",
    entries: [
      entry("a1", "Built a batch administration interface", "Cut support time"),
      entry("a2", "Ran the on-call rota"),
    ],
  },
  { subjectId: "b", title: "Analyst · Étude", entries: [entry("b1", "Wrote a billing export")] },
];

const ids = (query: string) =>
  searchLedgerGroups(groups, query).flatMap(({ entries }) => entries.map(({ id }) => id));

describe("searchLedgerGroups (#3837)", () => {
  it("keeps everything for an empty search", () => {
    expect(searchLedgerGroups(groups, "  ")).toBe(groups);
  });

  it("keeps the entries holding every word, in any order and any field", () => {
    expect(ids("interface batch")).toEqual(["a1"]);
    expect(ids("support")).toEqual(["a1"]);
    expect(ids("postgres rota")).toEqual(["a2"]);
  });

  it("matches a role's title, without accents or case, and drops roles with no match", () => {
    expect(ids("etude")).toEqual(["b1"]);
    expect(searchLedgerGroups(groups, "northwind")).toHaveLength(1);
    expect(ids("nothing like this")).toEqual([]);
  });
});
