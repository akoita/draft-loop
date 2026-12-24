import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { describe, expect, it } from "vitest";

import { repeatedLedgerEntryIds } from "./ledger-repeated-entries.js";

// Fictional accomplishments only.
const readsFrom = { entryIds: [], factIds: ["f"] };
const entry = (
  id: string,
  action: string,
  over: Partial<AccomplishmentLedgerEntry> = {},
): AccomplishmentLedgerEntry => ({
  id,
  subjectId: "s1",
  roleFactIds: ["f"],
  action: { basis: "inferred", value: action, readsFrom },
  part: { basis: "inferred", value: "led", readsFrom },
  scale: null,
  outcome: null,
  consequence: null,
  skills: [],
  strength: "activity-only",
  ...over,
});

const at = "2026-12-24T08:00:00.000Z";
const full = "Moved the monthly billing pipeline to event sourcing with replay tests";
const short = "Moved the monthly billing pipeline to event sourcing";

describe("entries a screen can fold (#4058)", () => {
  it("names the wording a fuller entry of the same subject carries", () => {
    expect(
      repeatedLedgerEntryIds({
        entries: [entry("short", short), entry("full", full), entry("other", "Trained the team")],
      }),
    ).toEqual(["short"]);
  });

  it("never names an entry the candidate marked or put in their own words", () => {
    const entries = [
      entry("limited", short, {
        review: { wrong: false, usage: "interview-only", reviewedAt: at },
      }),
      entry("stated", short, { part: { basis: "stated", value: "owned", statedAt: at } }),
      entry("full", full),
    ];
    expect(repeatedLedgerEntryIds({ entries })).toEqual([]);
  });

  it("lets the other wording count again once the fuller entry is marked wrong", () => {
    const entries = [
      entry("short", short),
      entry("full", full, { review: { wrong: true, reviewedAt: at } }),
    ];
    expect(repeatedLedgerEntryIds({ entries })).toEqual([]);
  });
});
