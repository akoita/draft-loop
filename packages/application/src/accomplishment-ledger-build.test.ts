import type { CanonicalCandidateProfile } from "@draft-loop/schemas";
import { maximumAccomplishmentLedgerEntries } from "@draft-loop/schemas/accomplishment-ledger";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";
import { createMemoryAccomplishmentLedgerStore } from "@draft-loop/storage/accomplishment-ledgers";
import { describe, expect, it } from "vitest";

import {
  accomplishmentLedgerProfileNotReviewedMessage,
  buildAccomplishmentLedger,
} from "./accomplishment-ledger-build.js";
import type { AccomplishmentLedgerExtractionRequest } from "./accomplishment-ledger-derivation.js";

// Fictional career facts only.
const cited = {
  storeId: "store-1",
  knowledgeBaseId: "kb-1",
  sourceId: "cv",
  versionId: "cv-v1",
  kind: "candidate-provided",
} as const;
const uncited = { ...cited, sourceId: "notes", versionId: "notes-v1" };
const text = "Lead engineer at Example Ledger, 2020-2024. Moved billing to event sourcing.";

const fact = (id: string, category: string, value: string) => ({
  id,
  category,
  subjectId: "employment-1",
  field: category,
  value,
  provenance: [{ ...cited, quote: value }],
});

function record(
  version: number,
  status: "draft" | "reviewed",
): CanonicalCandidateProfileVersionRecord {
  return {
    workspaceId: "owner",
    checksum: String(version).repeat(64),
    profile: {
      id: "profile-1",
      version,
      status,
      facts: [
        fact("fact-role", "role", "Lead engineer"),
        fact("fact-employer", "employer", "Example Ledger"),
      ],
    } as unknown as CanonicalCandidateProfile,
  };
}

const proposal = {
  entries: [
    {
      subjectNumber: 1,
      roleFactNumbers: [1, 2],
      strength: "activity-only",
      fields: [
        {
          name: "action",
          basis: "quoted",
          value: "Moved billing to event sourcing",
          excerpt: "Moved billing to event sourcing",
          sourceNumber: 1,
          entryNumbers: [],
          factNumbers: [],
        },
        {
          name: "part",
          basis: "inferred",
          value: "led",
          excerpt: "",
          sourceNumber: 0,
          entryNumbers: [],
          factNumbers: [1],
        },
      ],
    },
  ],
  patterns: [],
};

function setup(versions: readonly CanonicalCandidateProfileVersionRecord[]) {
  const store = createMemoryAccomplishmentLedgerStore();
  const requests: AccomplishmentLedgerExtractionRequest[] = [];
  const build = () =>
    buildAccomplishmentLedger({
      workspaceId: "owner",
      profileId: "profile-1",
      versions: async () => versions,
      store,
      readSources: async () => [
        { reference: cited, text },
        { reference: uncited, text: "Private notes that no fact cites." },
      ],
      extractor: {
        extract: async (request) => {
          requests.push(request);
          return proposal;
        },
      },
      now: () => "2026-12-06T10:00:00.000Z",
    });
  return { store, requests, build };
}

describe("building an accomplishment ledger", () => {
  it("builds from the newest reviewed version, sends only cited sources, and stores it", async () => {
    const { store, requests, build } = setup([
      record(1, "reviewed"),
      record(2, "reviewed"),
      record(3, "draft"),
    ]);
    const result = await build();

    expect(result.built).toBe(true);
    expect(result.ledger.profile).toEqual({
      id: "profile-1",
      version: 2,
      checksum: "2".repeat(64),
    });
    expect(result.ledger.entries).toHaveLength(1);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.sources).toEqual([{ number: 1, text }]);
    expect(await store.forProfileVersion("owner", "profile-1", 2)).toEqual(result.ledger);
  });

  it("returns the stored ledger of a version without calling the model again", async () => {
    const { requests, build } = setup([record(2, "reviewed")]);
    const first = await build();
    const second = await build();

    expect(second).toEqual({ ledger: first.ledger, built: false });
    expect(requests).toHaveLength(1);
  });

  it("keeps an earlier version's list and asks only for what it misses (#4062)", async () => {
    const first = record(2, "reviewed");
    const versions = [first];
    const { store, requests, build } = setup(versions);
    const { ledger } = await build();
    versions.push(record(3, "reviewed"));
    const result = await build();

    expect(result).toMatchObject({ built: true, ledger: { entries: ledger.entries } });
    expect(result.ledger).toMatchObject({ parentVersion: ledger.version, profile: { version: 3 } });
    expect(await store.forProfileVersion("owner", "profile-1", 3)).toEqual(result.ledger);
    // The only role is listed already, so the second build made no model call.
    expect(requests).toHaveLength(1);
  });

  it("extends a version's ledger on request and stores it as a correcting version (#3710)", async () => {
    const store = createMemoryAccomplishmentLedgerStore();
    const entry = proposal.entries[0] as (typeof proposal.entries)[number];
    const named = (value: string) => ({
      ...entry,
      fields: entry.fields.map((field) =>
        field.name === "action"
          ? { ...field, basis: "inferred", value, excerpt: "", sourceNumber: 0, factNumbers: [1] }
          : field,
      ),
    });
    let more: readonly string[] = ["Built D"];
    const ports = (extend: boolean) => ({
      workspaceId: "owner",
      profileId: "profile-1",
      versions: async () => [record(2, "reviewed")],
      store,
      readSources: async () => [{ reference: cited, text }],
      extractor: {
        extract: async (request: AccomplishmentLedgerExtractionRequest) => ({
          entries: (request.alreadyListed === undefined
            ? ["Built A", "Built B", "Built C"]
            : more
          ).map(named),
          patterns: [],
        }),
      },
      now: () => "2026-12-06T10:00:00.000Z",
      extend,
    });
    more = [];
    const first = await buildAccomplishmentLedger(ports(false));
    more = ["Built D"];
    const extended = await buildAccomplishmentLedger(ports(true));

    expect(extended.built).toBe(true);
    expect(extended.ledger.version).toBe(2);
    expect(extended.ledger.parentVersion).toBe(1);
    expect(extended.ledger.entries.slice(0, 3)).toEqual(first.ledger.entries);
    expect(extended.ledger.entries).toHaveLength(4);
    expect(await store.forProfileVersion("owner", "profile-1", 2)).toEqual(extended.ledger);

    // Nothing new: the stored ledger stands and no version is added.
    more = [];
    const again = await buildAccomplishmentLedger(ports(true));
    expect(again.built).toBe(false);
    expect(again.ledger).toEqual(extended.ledger);
  });

  it("makes no call to extend a full ledger (#3724)", async () => {
    const store = createMemoryAccomplishmentLedgerStore();
    const entry = proposal.entries[0] as (typeof proposal.entries)[number];
    let calls = 0;
    const ports = (extend: boolean) => ({
      workspaceId: "owner",
      profileId: "profile-1",
      versions: async () => [record(2, "reviewed")],
      store,
      readSources: async () => [{ reference: cited, text }],
      extractor: {
        extract: async () => {
          calls += 1;
          return { entries: [entry], patterns: [] };
        },
      },
      now: () => "2026-12-06T10:00:00.000Z",
      extend,
    });
    const first = await buildAccomplishmentLedger(ports(false));
    const one = first.ledger.entries[0] as (typeof first.ledger.entries)[number];
    await store.insert("owner", {
      ...first.ledger,
      version: 2,
      parentVersion: 1,
      entries: Array.from({ length: maximumAccomplishmentLedgerEntries }, (_, index) => ({
        ...one,
        id: `accomplishment-${index + 1}`,
      })),
    });
    const before = calls;
    const again = await buildAccomplishmentLedger(ports(true));

    expect(again.built).toBe(false);
    expect(again.ledger.entries).toHaveLength(maximumAccomplishmentLedgerEntries);
    expect(calls).toBe(before);
  });

  it("numbers a newer profile version's ledger after the last one", async () => {
    const { store, build } = setup([record(2, "reviewed"), record(4, "reviewed")]);
    await store.insert("owner", {
      ...(await setup([record(2, "reviewed")]).build()).ledger,
    });
    const result = await build();

    expect(result.ledger.version).toBe(2);
    expect(result.ledger.profile.version).toBe(4);
  });

  it("refuses a profile with no reviewed version", async () => {
    const { requests, build } = setup([record(1, "draft")]);
    await expect(build()).rejects.toThrow(accomplishmentLedgerProfileNotReviewedMessage);
    expect(requests).toHaveLength(0);
  });
});
