import { describe, expect, it } from "vitest";

import { accomplishmentLedgerSchema } from "./accomplishment-ledger.js";

const source = {
  storeId: "store-1",
  knowledgeBaseId: "kb-1",
  sourceId: "cv",
  versionId: "cv-v1",
  kind: "candidate-provided",
} as const;

const entry = (id: string) => ({
  id,
  subjectId: "employment-1",
  roleFactIds: ["fact-role"],
  action: {
    basis: "quoted",
    value: "Moved billing to event sourcing",
    excerpt: "Moved billing to event sourcing",
    source,
  },
  part: { basis: "inferred", value: "led", readsFrom: { entryIds: [], factIds: ["fact-role"] } },
  scale: null,
  outcome: null,
  consequence: null,
  skills: [],
  strength: "activity-only",
});

const ledger = {
  schemaVersion: 1,
  id: "ledger-1",
  version: 1,
  createdAt: "2026-12-06T10:00:00.000Z",
  profile: { id: "profile-1", version: 3, checksum: "a".repeat(64) },
  entries: [entry("a1"), entry("a2")],
  patterns: [{ id: "p1", kind: "through-line", text: "Owns money flows", entryIds: ["a1", "a2"] }],
};

describe("accomplishment ledger", () => {
  it("accepts quoted and inferred fields and a pattern across entries", () => {
    expect(accomplishmentLedgerSchema.parse(ledger)).toEqual(ledger);
  });

  it.each([
    ["a duplicate entry id", { ...ledger, entries: [entry("a1"), entry("a1")] }],
    [
      "a pattern over an unknown entry",
      { ...ledger, patterns: [{ ...ledger.patterns[0], entryIds: ["a1", "zz"] }] },
    ],
    [
      "a pattern over one entry",
      { ...ledger, patterns: [{ ...ledger.patterns[0], entryIds: ["a1"] }] },
    ],
    [
      "an inference that reads from nothing",
      {
        ...ledger,
        entries: [
          {
            ...entry("a1"),
            part: { basis: "inferred", value: "led", readsFrom: { entryIds: [], factIds: [] } },
          },
        ],
        patterns: [],
      },
    ],
    [
      "an inference over an unknown entry",
      {
        ...ledger,
        entries: [
          {
            ...entry("a1"),
            part: { basis: "inferred", value: "led", readsFrom: { entryIds: ["zz"], factIds: [] } },
          },
        ],
        patterns: [],
      },
    ],
    [
      "an entry without a role fact",
      { ...ledger, entries: [{ ...entry("a1"), roleFactIds: [] }], patterns: [] },
    ],
    [
      "an unknown part",
      {
        ...ledger,
        entries: [{ ...entry("a1"), part: { ...entry("a1").part, value: "helped" } }],
        patterns: [],
      },
    ],
  ])("refuses %s", (_name, candidate) => {
    expect(accomplishmentLedgerSchema.safeParse(candidate).success).toBe(false);
  });
});
