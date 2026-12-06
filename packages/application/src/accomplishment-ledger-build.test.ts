import type { CanonicalCandidateProfile } from "@draft-loop/schemas";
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
