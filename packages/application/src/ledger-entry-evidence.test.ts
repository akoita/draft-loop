import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { describe, expect, it } from "vitest";

import {
  CANDIDATE_CORRECTION_SOURCE_PATH,
  ledgerEntryEvidence,
  ledgerEntryUsableInCv,
} from "./ledger-entry-evidence.js";

const source = {
  storeId: "store-1",
  knowledgeBaseId: "kb-1",
  sourceId: "source-1",
  versionId: "version-1",
  kind: "candidate-provided" as const,
};
const quoted = (value: string, excerpt: string) =>
  ({ basis: "quoted", value, excerpt, source }) as AccomplishmentLedgerEntry["action"];

const entry: AccomplishmentLedgerEntry = {
  id: "entry-1",
  subjectId: "subject-1",
  roleFactIds: ["fact-1"],
  action: quoted("Rebuilt the billing export", "I rebuilt the billing export in 2024."),
  part: { basis: "inferred", value: "owned", readsFrom: { entryIds: [], factIds: ["fact-1"] } },
  scale: { basis: "stated", value: "For 40 customers", statedAt: "2026-10-01T10:00:00.000Z" },
  outcome: quoted("Cut export time", "I rebuilt the billing export in 2024."),
  consequence: {
    basis: "inferred",
    value: "Fewer support tickets",
    readsFrom: { entryIds: [], factIds: ["fact-1"] },
  },
  skills: [],
  strength: "stated-outcome",
};

describe("ledgerEntryEvidence", () => {
  it("cites each distinct source quote and the candidate's corrections, never an inference", () => {
    expect(ledgerEntryEvidence(entry)).toEqual([
      {
        sourcePath: "career-profile/source/source-1",
        locator: "version:version-1",
        excerpt: "I rebuilt the billing export in 2024.",
      },
      { sourcePath: CANDIDATE_CORRECTION_SOURCE_PATH, excerpt: "For 40 customers" },
    ]);
  });

  it("does not cite a quote from a public source", () => {
    const publicQuote = {
      basis: "quoted",
      value: "Spoke at a conference",
      excerpt: "Speaker list",
      source: { ...source, kind: "public-corroboration" },
    } as AccomplishmentLedgerEntry["action"];
    expect(
      ledgerEntryEvidence({ ...entry, action: publicQuote, scale: null, outcome: null }),
    ).toEqual([]);
  });

  it("gives nothing for an entry made of inferences", () => {
    const inferred = {
      ...entry.consequence,
      value: "Rebuilt it",
    } as AccomplishmentLedgerEntry["action"];
    expect(ledgerEntryEvidence({ ...entry, action: inferred, scale: null, outcome: null })).toEqual(
      [],
    );
  });
});

describe("ledgerEntryEvidence for an inferred field", () => {
  const inferredFrom = (entryIds: string[], factIds: string[]) =>
    ({
      basis: "inferred",
      value: "Rebuilt the billing export",
      readsFrom: { entryIds, factIds },
    }) as AccomplishmentLedgerEntry["action"];
  const bare = { ...entry, scale: null, outcome: null };
  const facts = [
    { id: "fact-1", value: "Billing lead", provenance: [{ ...source, quote: "I led billing." }] },
    { id: "fact-2", value: "Export rebuilt in 2024", provenance: [source] },
    {
      id: "fact-3",
      value: "Named in a press page",
      provenance: [{ ...source, kind: "public-corroboration" as const, quote: "Press." }],
    },
  ];

  it("cites the candidate's sources of the facts it reads from", () => {
    const evidence = ledgerEntryEvidence(
      { ...bare, action: inferredFrom([], ["fact-1", "fact-2", "fact-3", "missing"]) },
      { facts },
    );
    expect(evidence.map(({ excerpt }) => excerpt)).toEqual([
      "I led billing.",
      "Export rebuilt in 2024",
    ]);
    expect(evidence[0]?.sourcePath).toBe("career-profile/source/source-1");
  });

  it("cites the quotes of the usable entries it reads from, never itself", () => {
    const other = { ...entry, id: "entry-2" };
    const wrong = {
      ...entry,
      id: "entry-3",
      action: quoted("Other", "Another quote."),
      review: { wrong: true, reviewedAt: "2026-10-01T10:00:00.000Z" },
    };
    const evidence = ledgerEntryEvidence(
      { ...bare, action: inferredFrom(["entry-1", "entry-2", "entry-3"], []) },
      { entries: [entry, other, wrong] },
    );
    expect(evidence.map(({ excerpt }) => excerpt)).toEqual([
      "I rebuilt the billing export in 2024.",
      "For 40 customers",
    ]);
  });
});

describe("ledgerEntryUsableInCv", () => {
  it("refuses an entry marked wrong or kept out of CVs", () => {
    const reviewedAt = "2026-10-01T10:00:00.000Z";
    expect(ledgerEntryUsableInCv(entry)).toBe(true);
    expect(ledgerEntryUsableInCv({ ...entry, review: { wrong: false, reviewedAt } })).toBe(true);
    expect(ledgerEntryUsableInCv({ ...entry, review: { wrong: true, reviewedAt } })).toBe(false);
    expect(
      ledgerEntryUsableInCv({ ...entry, review: { wrong: false, usage: "never-say", reviewedAt } }),
    ).toBe(false);
  });
});
