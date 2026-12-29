import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";
import { requireAccomplishmentLedger } from "@draft-loop/storage/accomplishment-ledgers";
import { describe, expect, it } from "vitest";
import { applyAccomplishmentLedgerCorrections } from "./accomplishment-ledger-corrections.js";

import { ledgerFromFacts } from "./accomplishment-ledger-from-facts.js";

// Fictional facts only.
const at = "2026-12-29T09:00:00.000Z";
const document = {
  storeId: "store-1",
  knowledgeBaseId: "kb-1",
  sourceId: "career",
  versionId: "career-v1",
  kind: "candidate-provided",
} as const;
const fact = (id: string, category: string, value: string, more: object = {}) => ({
  id,
  subjectId: "job-a",
  category,
  field: category,
  value,
  provenance: [{ ...document, quote: value }],
  ...more,
});
const record = (version: number, facts: readonly object[]) =>
  ({
    checksum: String(version).repeat(64),
    workspaceId: "ws",
    profile: { id: "profile-1", version, status: "reviewed", facts },
  }) as unknown as CanonicalCandidateProfileVersionRecord;
const role = fact("f-role", "role", "Lead engineer");
const labels = fact("f-labels", "achievement", "Moved parcel labels to a printing queue");
const orders = fact("f-orders", "achievement", "Cut order errors from 12% to 3% with checks");
const build = (after: CanonicalCandidateProfileVersionRecord) => {
  const ledger = ledgerFromFacts({ after, createdAt: at });
  return requireAccomplishmentLedger(ledger);
};

describe("ledgerFromFacts", () => {
  it("lists each fact that states work, quoted from the evidence, and claims nothing more", () => {
    const ledger = build(
      record(1, [
        role,
        labels,
        fact("f-stack", "project", "TypeScript, Postgres and Terraform modules", {
          field: "technology stack",
          subjectId: "side-a",
        }),
        fact("f-orders", "achievement", "Cut order errors from 12% to 3% with checks", {
          provenance: [{ ...document, quote: "Order errors fell to 3%." }],
        }),
      ]),
    );

    expect(ledger).toMatchObject({ version: 1, profile: { version: 1 } });
    expect(ledger.entries.map(({ id }) => id)).toEqual(["fact-f-labels", "fact-f-orders"]);
    expect(ledger.entries[0]).toMatchObject({
      action: { basis: "quoted", value: labels.value, excerpt: labels.value, source: document },
      part: { basis: "inferred", value: "contributed" },
      outcome: null,
      strength: "activity-only",
    });
    // The passage lacks one of the numbers, so it does not stand behind the words.
    expect(ledger.entries[1]?.action.basis).toBe("inferred");
  });

  it("lists what a project is only where nothing says what was done there", () => {
    const project = (id: string, subjectId: string, field: string, value: string) =>
      fact(id, "project", value, { subjectId, field });
    const ledger = build(
      record(1, [
        project("a-1", "side-a", "contribution", "Wrote the harvest planner and its importer"),
        project("a-2", "side-a", "feature", "Shows weekly rainfall beside each planted field"),
        project("b-1", "side-b", "feature", "Prints shelf labels from a shared stock sheet"),
        project("b-2", "side-b", "feature", "Warns when two shelves carry one barcode"),
        project("b-3", "side-b", "feature", "Sends the evening count to every shop manager"),
        project("b-4", "side-b", "feature", "Keeps working while the network is down"),
      ]),
    );
    expect(ledger.entries.map(({ id }) => id)).toEqual([
      "fact-a-1",
      "fact-b-1",
      "fact-b-2",
      "fact-b-3",
    ]);
  });

  it("lists nothing for a profile that states no work", () => {
    expect(ledgerFromFacts({ after: record(1, [role]), createdAt: at })).toBeUndefined();
  });

  it("follows an edit: adds the new fact, drops the removed one and keeps a correction", () => {
    const before = record(1, [role, labels, orders]);
    const corrected = applyAccomplishmentLedgerCorrections(
      build(before),
      [{ kind: "wrong", entryId: "fact-f-labels", wrong: true }],
      at,
    );
    const next = ledgerFromFacts({
      after: record(2, [
        role,
        labels,
        fact("f-hiring", "achievement", "Hired and trained four apprentices"),
      ]),
      earlier: { ledger: corrected, profile: before },
      createdAt: at,
    });

    expect(next?.entries.map(({ id }) => id)).toEqual(["fact-f-labels", "fact-f-hiring"]);
    expect(next?.entries[0]?.review?.wrong).toBe(true);
    expect(next).toMatchObject({ version: 3, parentVersion: 2, profile: { version: 2 } });
    requireAccomplishmentLedger(next);
  });

  it("answers the same list again when it already took this version's facts", () => {
    const after = record(1, [role, labels]);
    const ledger = build(after);
    expect(ledgerFromFacts({ after, earlier: { ledger, profile: after }, createdAt: at })).toBe(
      ledger,
    );
  });
});
