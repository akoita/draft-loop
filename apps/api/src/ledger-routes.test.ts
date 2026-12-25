import type { ApplicationService } from "@draft-loop/application";
import { createMemoryAccomplishmentLedgerStore } from "@draft-loop/storage/accomplishment-ledgers";
import { fixtureAccomplishmentLedger } from "@draft-loop/storage/accomplishment-ledgers-conformance";
import { createMemoryFactSuggestionStore } from "@draft-loop/storage/fact-suggestions";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildApi } from "./app.js";
import type { AccomplishmentLedgers } from "./ledger-routes.js";

const ownerToken = "owner-token-for-tests-0123456789abcdef";
const authorization = `Bearer ${ownerToken}`;
const path = "/v1/workspaces/owner/profiles/profile-1/ledger";
// The store keys ledgers by the workspace's own id, which differs from the name in the path.
const storeId = "workspace-0001";

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

const version = (number: number, status: "draft" | "reviewed") => ({
  workspaceId: "owner",
  checksum: "a".repeat(64),
  profile: {
    id: "profile-1",
    version: number,
    status,
    facts: [],
    updatedAt: `2026-12-0${number}T10:00:00.000Z`,
    ...(status === "reviewed" ? { reviewedAt: `2026-12-0${number}T10:00:00.000Z` } : {}),
  },
});

async function api(versions: ReturnType<typeof version>[]) {
  const store = createMemoryAccomplishmentLedgerStore();
  const ledgers = {
    store,
    queue: vi.fn<AccomplishmentLedgers["queue"]>(async () => true),
    state: vi.fn<AccomplishmentLedgers["state"]>(async () => ({ status: "pending" as const })),
  };
  const service = {
    listCanonicalCandidateProfileVersions: async () => versions,
    reviewCanonicalCandidateProfile: async () => {
      const latest = versions[versions.length - 1];
      if (latest === undefined) throw new Error("no version to review");
      const reviewed = version(latest.profile.version + 1, "reviewed");
      reviewed.profile.facts = latest.profile.facts;
      versions.push(reviewed);
      return reviewed;
    },
    readWorkspace: async () => ({ id: storeId }),
  } as unknown as ApplicationService;
  app = await buildApi({
    ownerToken,
    application: {
      service,
      workspaceRoot: (workspaceId) => workspaceId,
      enqueueRun: async () => undefined,
      budgetCeiling: { maxRounds: 5, maxCostUsd: 3, maxDurationMs: 1_800_000 },
      monthUsage: async () => [],
      accomplishmentLedgers: ledgers,
      factSuggestions: createMemoryFactSuggestionStore(),
    },
  });
  const server = app;
  const call = async (method: "GET" | "POST", url = path, payload?: unknown) => {
    const response = await server.inject({
      method,
      url,
      headers: { authorization },
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });
    return { status: response.statusCode, body: response.json() };
  };
  return { call, ledgers, store };
}

describe("accomplishment ledger routes", () => {
  it("queues a build of the newest reviewed version", async () => {
    const { call, ledgers } = await api([version(2, "reviewed"), version(3, "draft")]);
    const response = await call("POST");

    expect(response).toEqual({
      status: 202,
      body: { stale: false, reviewedVersion: 2, build: { status: "pending" } },
    });
    expect(ledgers.queue).toHaveBeenCalledWith({
      workspaceId: "owner",
      profileId: "profile-1",
      profileVersion: 2,
    });
  });

  it("answers with the version's ledger and queues nothing when it exists", async () => {
    const { call, ledgers, store } = await api([version(5, "reviewed")]);
    const ledger = fixtureAccomplishmentLedger(2, 5);
    await store.insert(storeId, ledger);
    const response = await call("POST");

    expect(response).toEqual({
      status: 200,
      body: { ledger, stale: false, reviewedVersion: 5 },
    });
    expect(ledgers.queue).not.toHaveBeenCalled();
  });

  it("names the entries another one repeats, in the read and after a correction (#4058)", async () => {
    const { call, store } = await api([version(5, "reviewed")]);
    const ledger = fixtureAccomplishmentLedger(2, 5);
    const [first] = ledger.entries;
    if (first === undefined) throw new Error("the fixture holds no entry");
    const action = (value: string) => ({
      basis: "inferred" as const,
      value,
      readsFrom: { entryIds: [], factIds: [...first.roleFactIds] },
    });
    const entry = (id: string, value: string) => ({ ...first, id, action: action(value) });
    await store.insert(storeId, {
      ...ledger,
      entries: [
        ...ledger.entries,
        entry("full", "Moved the parcel labels to a printing queue with nightly replay"),
        entry("short", "Moved the parcel labels to a printing queue"),
      ],
    });

    expect((await call("GET")).body.repeatedEntryIds).toEqual(["short"]);
    const corrected = await call("POST", `${path}/corrections`, {
      baseVersion: 2,
      corrections: [{ kind: "wrong", entryId: "full", wrong: true }],
    });
    expect(corrected.status).toBe(200);
    expect(corrected.body.repeatedEntryIds).toBeUndefined();
  });

  it("queues an extension of the version's ledger when asked (#3710)", async () => {
    const { call, store, ledgers } = await api([version(3, "reviewed")]);
    const existing = fixtureAccomplishmentLedger(1, 3);
    await store.insert(storeId, existing);
    const response = await call("POST", path, { extend: true });

    expect(response.status).toBe(202);
    expect(response.body).toMatchObject({
      ledger: { version: 1 },
      stale: false,
      build: { status: "pending" },
    });
    expect(ledgers.queue).toHaveBeenCalledWith({
      workspaceId: "owner",
      profileId: "profile-1",
      profileVersion: 3,
      extend: true,
    });
  });

  it("refuses a build before any version is reviewed", async () => {
    const { call, ledgers } = await api([version(1, "draft")]);
    const response = await call("POST");

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("profile_not_reviewed");
    expect(ledgers.queue).not.toHaveBeenCalled();
  });

  it("reads the stored ledger as stale after a newer review, with the new build's state", async () => {
    const { call, store, ledgers } = await api([version(3, "reviewed"), version(6, "reviewed")]);
    const ledger = fixtureAccomplishmentLedger(1, 3);
    await store.insert(storeId, ledger);
    const response = await call("GET");

    expect(response).toEqual({
      status: 200,
      body: { ledger, stale: true, reviewedVersion: 6, build: { status: "pending" } },
    });
    expect(ledgers.state).toHaveBeenCalledWith({
      workspaceId: "owner",
      profileId: "profile-1",
      profileVersion: 6,
    });
  });

  it("brings the list to a profile version the person reviews, with no build (#4062)", async () => {
    const versions = [version(5, "reviewed"), version(6, "draft")];
    const { call, ledgers, store } = await api(versions);
    const fact = {
      id: "fact-role",
      category: "role",
      subjectId: "employment-1",
      field: "role",
      value: "Engineer",
      provenance: [],
    };
    for (const { profile } of versions) (profile.facts as unknown[]).push(fact);
    await store.insert(storeId, fixtureAccomplishmentLedger(1, 5));
    const review = "/v1/workspaces/owner/profiles/profile-1/review";
    await call("POST", review, { expectedVersion: 6 });

    const after = await call("GET");
    expect(after.body).toMatchObject({
      stale: false,
      reviewedVersion: 7,
      ledger: { version: 2, parentVersion: 1, profile: { version: 7 } },
    });
    expect(ledgers.queue).not.toHaveBeenCalled();
  });

  it("answers 404 with neither a ledger nor a build", async () => {
    const { call, ledgers } = await api([version(1, "reviewed")]);
    ledgers.state.mockResolvedValue(undefined);

    expect((await call("GET")).status).toBe(404);
  });

  it("gives an agent the newest ledger of the reviewed profile, marked stale after a newer review", async () => {
    const { call, store } = await api([version(3, "reviewed"), version(6, "reviewed")]);
    const agentPath = "/v1/workspaces/owner/agent-profile/ledger";
    expect((await call("GET", agentPath)).body.error.code).toBe("no_ledger");

    const ledger = fixtureAccomplishmentLedger(1, 3);
    await store.insert(storeId, ledger);
    expect(await call("GET", agentPath)).toEqual({
      status: 200,
      body: { ledger, stale: true, withheld: 0 },
    });
  });

  it("saves the candidate's corrections as the next version and refuses a stale base", async () => {
    const { call, store } = await api([version(5, "reviewed")]);
    await store.insert(storeId, fixtureAccomplishmentLedger(2, 5));
    const corrections = `${path}/corrections`;
    const response = await call("POST", corrections, {
      baseVersion: 2,
      corrections: [
        { kind: "correct", entryId: "a1", field: "outcome", value: "Same-day invoices" },
        { kind: "usage", entryId: "a1", usage: "interview-only" },
      ],
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ stale: false, reviewedVersion: 5 });
    expect(response.body.ledger).toMatchObject({ version: 3, parentVersion: 2 });
    expect(response.body.ledger.entries[0].outcome).toMatchObject({
      basis: "stated",
      value: "Same-day invoices",
    });
    expect(response.body.ledger.entries[0].review).toMatchObject({
      wrong: false,
      usage: "interview-only",
    });
    expect((await store.newestForProfile(storeId, "profile-1"))?.version).toBe(3);

    const stale = await call("POST", corrections, {
      baseVersion: 2,
      corrections: [{ kind: "wrong", entryId: "a1", wrong: true }],
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("ledger_changed");

    const unknown = await call("POST", corrections, {
      baseVersion: 3,
      corrections: [{ kind: "wrong", entryId: "missing", wrong: true }],
    });
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.code).toBe("unknown_entry");
  });

  it("answers 404 when there is no ledger to correct", async () => {
    const { call } = await api([version(5, "reviewed")]);
    const response = await call("POST", `${path}/corrections`, {
      baseVersion: 1,
      corrections: [{ kind: "wrong", entryId: "a1", wrong: true }],
    });
    expect(response.status).toBe(404);
  });
});
