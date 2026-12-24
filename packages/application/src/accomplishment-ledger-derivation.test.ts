import type { CanonicalCandidateProfileFact } from "@draft-loop/schemas";
import type { AccomplishmentLedger } from "@draft-loop/schemas/accomplishment-ledger";
import { accomplishmentLedgerProposalJsonSchema } from "@draft-loop/schemas/accomplishment-ledger-extraction";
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

  it("asks a subject again for what a long first answer missed (#3710)", async () => {
    const named = (action: string) =>
      proposedEntry({ action: field("action", "inferred", action, "", { factNumbers: [1] }) });
    const answers = [
      { entries: [named("Built A"), named("Built B"), named("Built C")], patterns: [] },
      { entries: [named("Built D")], patterns: [] },
    ];
    const requests: AccomplishmentLedgerExtractionRequest[] = [];
    const { ledger } = await deriveAccomplishmentLedger(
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
          return answers[requests.length - 1] ?? { entries: [], patterns: [] };
        },
      },
    );

    // Three entries earn a follow-up call; its single entry ends the subject.
    expect(requests.map((request) => request.operationId)).toEqual(["op-1-1", "op-1-1-more-1"]);
    expect(requests[0]?.alreadyListed).toBeUndefined();
    expect(requests[1]?.alreadyListed).toEqual(["Built A", "Built B", "Built C"]);
    expect(ledger.entries.map((entry) => entry.action.value)).toEqual([
      "Built A",
      "Built B",
      "Built C",
      "Built D",
    ]);
    expect(new Set(ledger.entries.map((entry) => entry.subjectId)).size).toBe(1);
  });

  it("names the facts no listed entry carries, and earns a short list one more call (#4023)", async () => {
    const stated = (id: string, category: string, value: string) => fact(id, category, value);
    const carried = "Moved the monthly billing pipeline to event sourcing";
    const lost =
      "Compared nightly, hourly and streaming imports on forty invented invoices and kept the nightly import";
    const profileFacts = [
      ...facts,
      stated("fact-carried", "achievement", `${carried}.`),
      stated("fact-lost", "achievement", `${lost}.`),
      stated(
        "fact-skill",
        "skill",
        "Kafka, PostgreSQL, Terraform, Kubernetes, Helm, Grafana, Loki",
      ),
    ];
    const named = (action: string) =>
      proposedEntry({ action: field("action", "inferred", action, "", { factNumbers: [3] }) });
    const command = {
      operationId: "op-1",
      ledgerId: "ledger-1",
      version: 1,
      createdAt: "2026-12-06T10:00:00.000Z",
      profile: { id: "profile-1", version: 2, checksum: "b".repeat(64), facts: profileFacts },
      sources: [{ reference, text }],
    };
    const run = async (answers: readonly string[][], extend?: AccomplishmentLedger) => {
      const requests: AccomplishmentLedgerExtractionRequest[] = [];
      const { ledger } = await deriveAccomplishmentLedger(
        { ...command, ...(extend === undefined ? {} : { version: extend.version + 1, extend }) },
        {
          extract: async (request) => {
            requests.push(request);
            return { entries: (answers[requests.length - 1] ?? []).map(named), patterns: [] };
          },
        },
      );
      return { ledger, requests };
    };

    const recovered = await run([[carried], [lost]]);
    expect(recovered.requests.map((request) => request.unlistedFactNumbers)).toEqual([
      undefined,
      [4],
    ]);
    expect(recovered.ledger.entries.map((entry) => entry.action.value)).toEqual([carried, lost]);

    // The model finds nothing in it: the same fact is not asked again in this build.
    const declined = await run([[carried], []]);
    expect(declined.requests).toHaveLength(2);

    // An extension asks a subject with a short list for the fact it never carried.
    const extended = await run([[lost]], declined.ledger);
    expect(extended.requests.map((request) => request.unlistedFactNumbers)).toEqual([[4]]);
    expect(extended.ledger.entries).toHaveLength(2);
    expect((await run([], extended.ledger)).requests).toHaveLength(0);
  });

  it("leaves out what a follow-up call only rewords, and asks no more for it (#4026)", async () => {
    const named = (action: string) =>
      proposedEntry({ action: field("action", "inferred", action, "", { factNumbers: [1] }) });
    const listed = [
      "Built the nightly invoice import with retries",
      "Moved the parcel labels to a shared template service",
      "Trained four colleagues on the release checklist",
    ];
    const fresh = "Replaced the manual stock count with barcode scanners";
    const answers = [
      listed,
      ["Built the nightly invoice import", "Moved parcel labels to a shared template", fresh],
    ];
    const requests: AccomplishmentLedgerExtractionRequest[] = [];
    const { ledger, notes } = await deriveAccomplishmentLedger(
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
          return {
            entries: (answers[requests.length - 1] ?? []).map(named),
            // The pattern reads the second answer's third entry, whatever was left out before it.
            patterns:
              requests.length === 2
                ? [{ kind: "through-line", text: "Imports and stock", entryNumbers: [1, 3] }]
                : [],
          };
        },
      },
    );

    expect(ledger.entries.map((entry) => entry.action.value)).toEqual([...listed, fresh]);
    expect(notes.repeatedEntries).toBe(2);
    expect(requests).toHaveLength(2);
    // Its other entry was left out, so the pattern no longer reads two.
    expect(ledger.patterns).toEqual([]);
  });

  it("extends a ledger with what its long subjects missed, keeping its entries (#3710)", async () => {
    const named = (action: string) =>
      proposedEntry({ action: field("action", "inferred", action, "", { factNumbers: [1] }) });
    const command = {
      operationId: "op-1",
      ledgerId: "ledger-1",
      version: 1,
      createdAt: "2026-12-06T10:00:00.000Z",
      profile: { id: "profile-1", version: 2, checksum: "b".repeat(64), facts },
      sources: [{ reference, text }],
    };
    const first = await deriveAccomplishmentLedger(command, {
      extract: async (request) =>
        request.alreadyListed === undefined
          ? { entries: [named("Built A"), named("Built B"), named("Built C")], patterns: [] }
          : { entries: [], patterns: [] },
    });
    const requests: AccomplishmentLedgerExtractionRequest[] = [];
    const { ledger } = await deriveAccomplishmentLedger(
      { ...command, version: 2, extend: first.ledger },
      {
        extract: async (request) => {
          requests.push(request);
          return { entries: [named("Built D")], patterns: [] };
        },
      },
    );

    // No first pass again: one follow-up call, shown what the ledger already lists.
    expect(requests).toHaveLength(1);
    expect(requests[0]?.alreadyListed).toEqual(["Built A", "Built B", "Built C"]);
    expect(ledger.parentVersion).toBe(1);
    expect(ledger.entries.slice(0, 3)).toEqual(first.ledger.entries);
    expect(ledger.entries.map((entry) => entry.id)).toEqual([
      "accomplishment-1",
      "accomplishment-2",
      "accomplishment-3",
      "accomplishment-4",
    ]);
    expect(ledger.entries[3]?.action.value).toBe("Built D");
  });

  it("names a project by its description and asks an empty subject again in an extension (#3726)", async () => {
    const placed = (id: string, field: string, value: string) =>
      ({
        ...fact(id, "project", value),
        subjectId: "profile-subject-1",
        field,
      }) as CanonicalCandidateProfileFact;
    const projectFacts = [
      ...facts,
      placed("fact-isolation", "isolation", "The API has no route to the internet."),
      placed("fact-description", "project description", "Ledger replay tool"),
    ];
    const command = {
      operationId: "op-1",
      ledgerId: "ledger-1",
      version: 1,
      createdAt: "2026-12-06T10:00:00.000Z",
      profile: { id: "profile-1", version: 2, checksum: "b".repeat(64), facts: projectFacts },
      sources: [{ reference, text }],
    };
    const named = (action: string, subjectNumber: number) =>
      proposedEntry(
        { action: field("action", "inferred", action, "", { factNumbers: [1] }) },
        subjectNumber,
      );
    // The first build: the role lists one entry, the project answers with none.
    const first = await deriveAccomplishmentLedger(command, {
      extract: async (request) =>
        request.subjectNumber === 1
          ? { entries: [named("Built A", 1)], patterns: [] }
          : { entries: [], patterns: [] },
    });
    expect(first.notes.emptySubjects).toBe(1);
    // An answer without a reason, as before #3734, still parses and counts as unstated.
    expect(first.notes.emptySubjectReasons).toEqual([{ subjectNumber: 2, reason: "unstated" }]);

    const requests: AccomplishmentLedgerExtractionRequest[] = [];
    const { ledger } = await deriveAccomplishmentLedger(
      { ...command, version: 2, extend: first.ledger },
      {
        extract: async (request) => {
          requests.push(request);
          return { entries: [named("Built the isolated fetcher", 2)], patterns: [] };
        },
      },
    );

    expect(requests[0]?.subjects[1]).toEqual({ number: 2, label: "Project: Ledger replay tool" });

    // Achievements alone, with no project fact, are named by what they are about (#3728).
    const achievement = (id: string, field: string) =>
      ({
        ...fact(id, "achievement", "Row counts matched."),
        subjectId: "profile-subject-2",
        field,
      }) as CanonicalCandidateProfileFact;
    const labelled: AccomplishmentLedgerExtractionRequest[] = [];
    await deriveAccomplishmentLedger(
      {
        ...command,
        profile: {
          ...command.profile,
          facts: [
            ...facts,
            achievement("fact-scope", "migration scope"),
            achievement("fact-gate", "verification gate"),
          ],
        },
      },
      {
        extract: async (request) => {
          labelled.push(request);
          return { entries: [], patterns: [] };
        },
      },
    );
    expect(labelled[0]?.subjects[1]).toEqual({
      number: 2,
      label: "Project: migration scope; verification gate",
    });
    // Only the empty subject is asked, with a first call that shows nothing as listed.
    expect(requests.map((request) => request.operationId)).toEqual(["op-1-2"]);
    expect(requests[0]?.alreadyListed).toBeUndefined();
    expect(ledger.entries.map((entry) => entry.subjectId)).toEqual([
      "employment-1",
      "profile-subject-1",
    ]);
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

describe("why a subject lists nothing (#3734)", () => {
  it("requires a reason in the provider schema and keeps the one the model gave", async () => {
    expect((accomplishmentLedgerProposalJsonSchema as { required?: string[] }).required).toContain(
      "noEntriesReason",
    );
    const { notes } = await deriveAccomplishmentLedger(
      {
        operationId: "op-1",
        ledgerId: "ledger-1",
        version: 1,
        createdAt: "2026-12-06T10:00:00.000Z",
        profile: { id: "profile-1", version: 2, checksum: "b".repeat(64), facts },
        sources: [{ reference, text }],
      },
      {
        extract: async () => ({
          entries: [],
          patterns: [],
          noEntriesReason: "subject-unclear",
        }),
      },
    );
    expect(notes.emptySubjects).toBe(notes.emptySubjectReasons.length);
    expect(notes.emptySubjectReasons.every((empty) => empty.reason === "subject-unclear")).toBe(
      true,
    );
  });

  it("refuses a reason outside the fixed set", async () => {
    await expect(
      deriveAccomplishmentLedger(
        {
          operationId: "op-1",
          ledgerId: "ledger-1",
          version: 1,
          createdAt: "2026-12-06T10:00:00.000Z",
          profile: { id: "profile-1", version: 2, checksum: "b".repeat(64), facts },
          sources: [{ reference, text }],
        },
        { extract: async () => ({ entries: [], patterns: [], noEntriesReason: "free text" }) },
      ),
    ).rejects.toThrow();
  });
});
