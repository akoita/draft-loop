import { describe, expect, it } from "vitest";
import { normalizeLedgerResult } from "./accomplishment-ledger-contract.js";

// The service stores at most this many (`maximumAccomplishmentLedgerEntries` in the schemas).
const maximumAccomplishmentLedgerEntries = 1_000;

const entry = (number: number) => ({
  id: `accomplishment-${number}`,
  subjectId: "subject-1",
  roleFactIds: ["fact-1"],
  action: { value: "Moved billing to event sourcing" },
  part: { value: "owned" },
  skills: [],
  strength: "activity-only",
});

const result = (entries: number) => ({
  workspaceId: "workspace-1",
  profileId: "profile-1",
  view: {
    ledger: {
      version: 1,
      profileVersion: 1,
      createdAt: "2026-01-01T00:00:00Z",
      entries: Array.from({ length: entries }, (_, index) => entry(index + 1)),
      patterns: [],
    },
    stale: false,
  },
});

describe("the screen's accomplishment list bound", () => {
  it("shows a list as long as the service may store", () => {
    const shown = normalizeLedgerResult(result(maximumAccomplishmentLedgerEntries));
    expect(shown?.view?.ledger?.entries).toHaveLength(maximumAccomplishmentLedgerEntries);
  });

  it("refuses a longer one", () => {
    expect(normalizeLedgerResult(result(maximumAccomplishmentLedgerEntries + 1))).toBeUndefined();
  });
});
