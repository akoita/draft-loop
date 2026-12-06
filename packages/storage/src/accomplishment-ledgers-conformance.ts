import type { AccomplishmentLedger } from "@draft-loop/schemas/accomplishment-ledger";
import { expect } from "vitest";

import type { AccomplishmentLedgerStore } from "./accomplishment-ledgers.js";

// Fictional accomplishments and quotes only.
const source = {
  storeId: "store-1",
  knowledgeBaseId: "kb-1",
  sourceId: "cv",
  versionId: "cv-v1",
  kind: "candidate-provided",
} as const;

/** A one-entry ledger of profile `profile-1` at `profileVersion`. */
export function fixtureAccomplishmentLedger(
  version: number,
  profileVersion: number,
  overrides: Partial<AccomplishmentLedger> = {},
): AccomplishmentLedger {
  return {
    schemaVersion: 1,
    id: "ledger-1",
    version,
    createdAt: `2026-12-06T10:0${version % 10}:00.000Z`,
    profile: { id: "profile-1", version: profileVersion, checksum: "a".repeat(64) },
    entries: [
      {
        id: "a1",
        subjectId: "employment-1",
        roleFactIds: ["fact-role"],
        action: {
          basis: "quoted",
          value: "Moved billing to event sourcing",
          excerpt: "Moved billing to event sourcing",
          source,
        },
        part: {
          basis: "inferred",
          value: "led",
          readsFrom: { entryIds: [], factIds: ["fact-role"] },
        },
        scale: null,
        outcome: null,
        consequence: null,
        skills: [],
        strength: "activity-only",
      },
    ],
    patterns: [],
    ...overrides,
  };
}

/**
 * The contract every accomplishment ledger store keeps. `other` is another tenant's store on the
 * same backing service, or undefined when the backing service holds one tenant.
 */
export async function expectAccomplishmentLedgerStore(
  store: AccomplishmentLedgerStore,
  other?: AccomplishmentLedgerStore,
): Promise<void> {
  const first = fixtureAccomplishmentLedger(1, 3);
  const second = fixtureAccomplishmentLedger(2, 5);
  await store.insert("owner", first);
  await store.insert("owner", second);

  expect(await store.get("owner", "ledger-1", 1)).toEqual(first);
  expect(await store.get("owner", "ledger-1", 3)).toBeUndefined();
  expect(await store.get("someone-else", "ledger-1", 1)).toBeUndefined();
  expect(await store.forProfileVersion("owner", "profile-1", 3)).toEqual(first);
  expect(await store.forProfileVersion("owner", "profile-1", 4)).toBeUndefined();
  expect(await store.newestForProfile("owner", "profile-1")).toEqual(second);
  expect(await store.newestForProfile("owner", "profile-2")).toBeUndefined();
  expect(await store.newestForProfile("someone-else", "profile-1")).toBeUndefined();

  // A version is written once, and a profile version has one ledger.
  await expect(
    store.insert("owner", { ...first, createdAt: second.createdAt }),
  ).rejects.toMatchObject({ code: "duplicate_ledger" });
  await expect(store.insert("owner", fixtureAccomplishmentLedger(3, 5))).rejects.toMatchObject({
    code: "duplicate_ledger",
  });
  await expect(
    store.insert("owner", {
      ...fixtureAccomplishmentLedger(4, 6),
      entries: [],
      patterns: [{ id: "p1", kind: "through-line", text: "x", entryIds: ["a1", "a2"] }],
    }),
  ).rejects.toMatchObject({ code: "invalid_ledger" });

  // A corrected version of a profile version is kept and read as the newest; a second build
  // of that profile version still collides.
  const corrected = fixtureAccomplishmentLedger(3, 5, { parentVersion: 2 });
  await store.insert("owner", corrected);
  expect(await store.newestForProfile("owner", "profile-1")).toEqual(corrected);
  expect(await store.forProfileVersion("owner", "profile-1", 5)).toEqual(corrected);
  expect(await store.get("owner", "ledger-1", 2)).toEqual(second);
  await expect(store.insert("owner", fixtureAccomplishmentLedger(4, 5))).rejects.toMatchObject({
    code: "duplicate_ledger",
  });
  await expect(
    store.insert("owner", fixtureAccomplishmentLedger(3, 5, { parentVersion: 2 })),
  ).rejects.toMatchObject({ code: "duplicate_ledger" });

  // Another workspace keeps its own versions.
  await store.insert("someone-else", first);
  expect(await store.get("someone-else", "ledger-1", 1)).toEqual(first);

  if (other !== undefined) {
    expect(await other.get("owner", "ledger-1", 1)).toBeUndefined();
    await other.insert("owner", first);
    expect(await other.newestForProfile("owner", "profile-1")).toEqual(first);
  }
}
