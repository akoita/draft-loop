import type { AccomplishmentLedger } from "@draft-loop/schemas/accomplishment-ledger";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";
import {
  createMemoryAccomplishmentLedgerStore,
  requireAccomplishmentLedger,
} from "@draft-loop/storage/accomplishment-ledgers";
import { describe, expect, it } from "vitest";

import { followedAccomplishmentLedger } from "./accomplishment-ledger-follow.js";
import { movedAccomplishmentLedger } from "./accomplishment-ledger-move.js";

// Fictional facts only: one career document, read twice.
const at = "2026-12-25T09:00:00.000Z";
const document = {
  storeId: "store-1",
  knowledgeBaseId: "kb-1",
  sourceId: "career",
  versionId: "career-v1",
  kind: "candidate-provided",
} as const;
type Fact = Readonly<Record<string, unknown>>;
const fact = (
  id: string,
  subjectId: string,
  category: string,
  value: string,
  quote: string,
  versionId = "career-v1",
): Fact => ({
  id,
  subjectId,
  category,
  field: category === "project" ? "name" : category,
  value,
  provenance: [{ ...document, versionId, quote }],
});
const billing = "Moved billing to event sourcing, which cut month-end closing from 5 days to 1.";
const orchard = "Orchard is a planner for small farms that I built and run alone.";
const heading = "Lead engineer, Example Ledger, 2020 to 2024";

const record = (version: number, facts: readonly Fact[]) =>
  ({
    checksum: String(version).repeat(64),
    workspaceId: "ws",
    profile: { id: "profile-1", version, status: "reviewed", facts },
  }) as unknown as CanonicalCandidateProfileVersionRecord;
const before = record(3, [
  fact("old-role", "job-a", "role", "Lead engineer", heading),
  fact("old-employer", "job-a", "employer", "Example Ledger", heading),
  fact("old-billing", "job-a", "achievement", "Moved billing to event sourcing", billing),
  fact("old-orchard", "side-a", "project", "Planner for small farms", orchard),
]);
const reading = [
  fact("new-role", "job-9", "role", "Lead Engineer", heading),
  fact("new-employer", "job-9", "employer", "Example Ledger", heading),
  fact("new-days", "job-9", "achievement", "Month-end closing in 1 day", billing),
  fact("new-orchard", "project-9", "project", "Orchard", orchard),
];
const inferred = (value: string, factIds: readonly string[], entryIds: readonly string[] = []) => ({
  basis: "inferred" as const,
  value,
  readsFrom: { factIds: [...factIds], entryIds: [...entryIds] },
});
const entry = (id: string, subjectId: string, roleFactId: string, extra: object) => ({
  id,
  subjectId,
  roleFactIds: [roleFactId],
  part: inferred("led", [roleFactId]),
  scale: null,
  outcome: null,
  consequence: null,
  skills: [],
  strength: "activity-only",
  ...extra,
});
const ledger = requireAccomplishmentLedger({
  schemaVersion: 1,
  id: "ledger-1",
  version: 7,
  createdAt: at,
  profile: { id: "profile-1", version: 3, checksum: "3".repeat(64) },
  entries: [
    entry("a1", "job-a", "old-role", {
      action: { basis: "quoted", value: "Moved billing", excerpt: billing, source: document },
      outcome: { basis: "stated", value: "Closing takes a day", statedAt: at },
      review: { wrong: false, usage: "interview-only", reviewedAt: at },
    }),
    entry("a2", "job-a", "old-role", { action: inferred("Ran the migration", ["old-billing"]) }),
    entry("a3", "side-a", "old-orchard", { action: inferred("Built Orchard", ["old-orchard"]) }),
    entry("a4", "job-a", "old-role", { action: inferred("Led the work", [], ["a2"]) }),
  ],
  patterns: [
    { id: "p1", kind: "through-line", text: "Owns what they build", entryIds: ["a1", "a3"] },
  ],
});
const move = (facts: readonly Fact[], from: AccomplishmentLedger = ledger) =>
  movedAccomplishmentLedger(from, before, record(8, facts), at);

describe("movedAccomplishmentLedger", () => {
  it("finds each role and project again by the passages both readings quote", () => {
    const moved = requireAccomplishmentLedger(move(reading));

    expect(moved).toMatchObject({
      version: 8,
      parentVersion: 7,
      profile: { version: 8, checksum: "8".repeat(64) },
      patterns: ledger.patterns,
    });
    expect(moved.entries.map(({ id, subjectId }) => [id, subjectId])).toEqual([
      ["a1", "job-9"],
      ["a2", "job-9"],
      ["a3", "project-9"],
      ["a4", "job-9"],
    ]);
    // The words, quotes and the candidate's own corrections stay; what they read from is new.
    expect(moved.entries[0]).toEqual({
      ...ledger.entries[0],
      subjectId: "job-9",
      roleFactIds: ["new-role", "new-employer"],
      part: inferred("led", ["new-role"]),
    });
    expect(moved.entries[1]?.action).toEqual(inferred("Ran the migration", ["new-days"]));
    expect(moved.entries[2]?.roleFactIds).toEqual(["new-orchard"]);
  });

  it("leaves out an entry whose project is gone, and what only read from it", () => {
    const moved = move(reading.filter(({ subjectId }) => subjectId !== "project-9"));

    expect(moved?.entries.map(({ id }) => id)).toEqual(["a1", "a2", "a4"]);
    expect(requireAccomplishmentLedger(moved).patterns).toEqual([]);
  });

  it("puts a job the new reading split on the part that names the employer", () => {
    const split = [
      ...reading,
      fact("loose-1", "loose", "achievement", "Event sourcing for billing", billing),
      fact("loose-2", "loose", "role", "Lead engineer", heading),
    ];
    expect(move(split)?.entries[0]?.subjectId).toBe("job-9");
  });

  it("finds no place for the entries when the documents changed", () => {
    const rewritten = reading.map((item) => ({
      ...item,
      value: `${item.value} again`,
      provenance: [{ ...document, versionId: "career-v2", quote: heading }],
    }));
    expect(move(rewritten)).toBeUndefined();
    expect(move([])).toBeUndefined();
    expect(
      move(reading, { ...ledger, profile: { ...ledger.profile, version: 2 } }),
    ).toBeUndefined();
  });
});

describe("followedAccomplishmentLedger", () => {
  async function follow(after: CanonicalCandidateProfileVersionRecord) {
    const store = createMemoryAccomplishmentLedgerStore();
    await store.insert("ws", ledger);
    const ports = { workspaceId: "ws", store, version: async () => before, now: () => at };
    return { store, ports, followed: await followedAccomplishmentLedger(ports, after) };
  }

  it("stores the list once for a profile read again", async () => {
    const after = record(8, reading);
    const { store, ports, followed } = await follow(after);

    expect(followed?.entries).toHaveLength(4);
    expect(await store.forProfileVersion("ws", "profile-1", 8)).toEqual(followed);
    expect(await followedAccomplishmentLedger(ports, after)).toEqual(followed);
  });

  it("restates only the fact the person corrected, and keeps their own corrections", async () => {
    const corrected = before.profile.facts.map((item) =>
      item.id === "old-billing" ? { ...item, value: "Moved invoicing to a nightly batch" } : item,
    );
    const { followed } = await follow(record(4, corrected as never));

    // a2 read from the corrected fact and a4 only from a2; a1 holds the person's own words.
    expect(followed?.entries.map(({ id }) => id)).toEqual(["a1", "a3", "fact-old-billing"]);
    expect(followed?.entries[0]?.outcome).toEqual(ledger.entries[0]?.outcome);
    expect(followed?.entries[2]?.action.value).toBe("Moved invoicing to a nightly batch");
  });

  it("brings nothing to a draft or to an earlier version", async () => {
    const draft = record(8, reading);
    const unreviewed = { ...draft, profile: { ...draft.profile, status: "draft" as const } };
    expect((await follow(unreviewed)).followed).toBeUndefined();
    expect((await follow(record(2, reading))).followed).toBeUndefined();
  });
});
