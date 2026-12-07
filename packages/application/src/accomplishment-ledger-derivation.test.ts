import type { CanonicalCandidateProfileFact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import {
  type AccomplishmentLedgerExtractionRequest,
  deriveAccomplishmentLedger,
} from "./accomplishment-ledger-derivation.js";

const reference = {
  storeId: "store-1",
  knowledgeBaseId: "kb-1",
  sourceId: "cv",
  versionId: "cv-v1",
  kind: "candidate-provided",
} as const;
const text =
  "Lead engineer at Example Ledger, 2020-2024. Moved billing to event sourcing. Cut invoice errors by 1,200 a month for 40 clients.";

const fact = (id: string, category: string, value: string): CanonicalCandidateProfileFact =>
  ({
    id,
    category,
    subjectId: "employment-1",
    field: category,
    value,
    provenance: [{ ...reference, quote: value }],
  }) as CanonicalCandidateProfileFact;

const facts = [
  fact("fact-role", "role", "Lead engineer"),
  fact("fact-employer", "employer", "Example Ledger"),
];

const field = (name: string, basis: string, value: string, excerpt = "", extra: object = {}) => ({
  name,
  basis,
  value,
  excerpt,
  sourceNumber: basis === "quoted" ? 1 : 0,
  entryNumbers: [],
  factNumbers: [],
  ...extra,
});

const fields = {
  action: field(
    "action",
    "quoted",
    "Moved billing to event sourcing",
    "Moved billing to event sourcing",
  ),
  part: field("part", "inferred", "led", "", { factNumbers: [1] }),
  scale: field("scale", "quoted", "40 clients", "for 40 clients"),
  outcome: field(
    "outcome",
    "quoted",
    "1200 fewer invoice errors a month",
    "Cut invoice errors by 1,200 a month",
  ),
  consequence: field("consequence", "inferred", "Fewer support calls", "", { entryNumbers: [1] }),
  skill: field("skill", "inferred", "Event sourcing", "", { entryNumbers: [1] }),
};

const proposedEntry = (
  overrides: Partial<Record<keyof typeof fields, object | null>> = {},
  subjectNumber = 1,
) => ({
  subjectNumber,
  roleFactNumbers: [1, 2],
  strength: "measured-outcome",
  fields: Object.entries({ ...fields, ...overrides }).flatMap(([, value]) =>
    value === null ? [] : [value],
  ),
});

async function derive(proposal: object) {
  const requests: AccomplishmentLedgerExtractionRequest[] = [];
  const result = await deriveAccomplishmentLedger(
    {
      operationId: "op-1",
      ledgerId: "ledger-1",
      version: 1,
      createdAt: "2026-12-06T10:00:00.000Z",
      profile: { id: "profile-1", version: 2, checksum: "b".repeat(64), facts },
      sources: [{ reference, text }],
    },
    {
      extract: async (request) => {
        requests.push(request);
        return proposal;
      },
    },
  );
  return { ...result, requests };
}

describe("deriving an accomplishment ledger", () => {
  it("calls only for subjects that can hold accomplishments (#3626)", async () => {
    const placed = (id: string, category: string, value: string, subjectId: string) =>
      ({ ...fact(id, category, value), subjectId }) as CanonicalCandidateProfileFact;
    const requests: AccomplishmentLedgerExtractionRequest[] = [];
    await deriveAccomplishmentLedger(
      {
        operationId: "op-1",
        ledgerId: "ledger-1",
        version: 1,
        createdAt: "2026-12-06T10:00:00.000Z",
        profile: {
          id: "profile-1",
          version: 2,
          checksum: "b".repeat(64),
          facts: [
            ...facts,
            placed("fact-cert", "certification", "Cloud Engineer", "cert-1"),
            placed("fact-lang", "language", "French", "language-1"),
            placed("fact-project", "project", "Ledger replay tool", "project-1"),
          ],
        },
        sources: [{ reference, text }],
      },
      {
        extract: async (request) => {
          requests.push(request);
          return { entries: [], patterns: [] };
        },
      },
    );
    expect(requests.map((request) => request.subjectNumber)).toEqual([1, 4]);
    expect(requests[0]?.subjects).toHaveLength(4);
  });

  it("sends numbers instead of ids and keeps a grounded entry as proposed", async () => {
    const { ledger, notes, requests } = await derive({
      entries: [
        proposedEntry(),
        proposedEntry({ action: field("action", "quoted", "Moved billing", "Moved billing") }),
      ],
      patterns: [{ kind: "through-line", text: "Owns money flows", entryNumbers: [1, 2] }],
    });
    expect(requests[0]?.subjects).toEqual([
      { number: 1, label: "Lead engineer at Example Ledger" },
    ]);
    expect(JSON.stringify(requests[0])).not.toContain("fact-role");
    expect(ledger.entries.map((entry) => entry.id)).toEqual([
      "accomplishment-1",
      "accomplishment-2",
    ]);
    expect(ledger.entries[0]).toMatchObject({
      subjectId: "employment-1",
      roleFactIds: ["fact-role", "fact-employer"],
      outcome: { basis: "quoted", source: reference },
      part: { basis: "inferred", readsFrom: { factIds: ["fact-role"], entryIds: [] } },
    });
    // An inference naming only its own entry falls back to the facts that place it.
    expect(ledger.entries[0]?.consequence).toBeNull();
    expect(ledger.patterns).toEqual([
      {
        id: "pattern-1",
        kind: "through-line",
        text: "Owns money flows",
        entryIds: ["accomplishment-1", "accomplishment-2"],
      },
    ]);
    expect(notes).toMatchObject({ proposedEntries: 2, droppedEntries: 0, fieldsDropped: 0 });
  });

  it("turns a misquoted action into an inference, drops an invented number and a pattern over a missing entry", async () => {
    const { ledger, notes } = await derive({
      entries: [
        proposedEntry({
          action: field("action", "quoted", "Rebuilt billing", "Rebuilt the whole billing stack"),
          outcome: field(
            "outcome",
            "quoted",
            "3000 fewer errors",
            "Cut invoice errors by 1,200 a month",
          ),
          scale: null,
        }),
      ],
      patterns: [{ kind: "progression", text: "Grew", entryNumbers: [1, 5] }],
    });
    expect(ledger.entries).toHaveLength(1);
    expect(ledger.entries[0]).toMatchObject({
      action: {
        basis: "inferred",
        value: "Rebuilt billing",
        readsFrom: { factIds: ["fact-role", "fact-employer"] },
      },
      outcome: null,
      scale: null,
    });
    expect(ledger.patterns).toEqual([]);
    expect(notes).toMatchObject({
      droppedEntries: 0,
      quotesInferred: 1,
      fieldsDropped: 1,
      droppedPatterns: 1,
    });
  });
});
