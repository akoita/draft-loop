import type { ApplicationService, HostedKnowledgeIntake } from "@draft-loop/application";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";
import { createMemoryAccomplishmentLedgerStore } from "@draft-loop/storage/accomplishment-ledgers";
import { fixtureAccomplishmentLedger } from "@draft-loop/storage/accomplishment-ledgers-conformance";
import {
  createMemoryFactSuggestionStore,
  type FactSuggestionStore,
} from "@draft-loop/storage/fact-suggestions";
import { fixtureFactSuggestion } from "@draft-loop/storage/fact-suggestions-conformance";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";

import { buildApi } from "./app.js";

const ownerToken = "owner-token-for-tests-0123456789abcdef";
const authorization = `Bearer ${ownerToken}`;
const base = "/v1/workspaces/owner/profiles/profile-1/suggestions";

// Fictional facts and quotes only.
const reference = {
  storeId: "store-1",
  knowledgeBaseId: "kb-1",
  sourceId: "cv",
  versionId: "cv-v1",
  kind: "candidate-provided",
};
function profileRecord(version: number, value: string, status = "reviewed") {
  return {
    checksum: String(version).repeat(64),
    profile: {
      id: "profile-1",
      version,
      status,
      facts: [
        {
          id: "fact-1",
          category: "achievement",
          field: "team size",
          value,
          provenance: [reference],
        },
        {
          id: "fact-role",
          category: "role",
          subjectId: "employment-1",
          field: "role",
          value: "Engineer",
          provenance: [reference],
        },
      ],
      issues: [],
    },
  } as unknown as CanonicalCandidateProfileVersionRecord;
}

let app: FastifyInstance;

async function build(
  store: FactSuggestionStore,
  ledgers = createMemoryAccomplishmentLedgerStore(),
) {
  let latest = profileRecord(3, "Led a team of 5");
  const added: string[] = [];
  const cited: string[][] = [];
  const service = {
    getCanonicalCandidateProfile: async () => latest,
    readWorkspace: async () => ({ id: "owner" }),
    saveAcceptedProfileChanges: async (command: {
      expectedVersion: number;
      patch: { facts: { value: string }[] };
      statements: { sourceId: string }[];
    }) => {
      cited.push(command.statements.map(({ sourceId }) => sourceId));
      const [fact] = command.patch.facts;
      latest = profileRecord(command.expectedVersion + 2, fact?.value ?? "");
      return latest;
    },
  } as unknown as ApplicationService;
  const intake = {
    ensureStore: async () => ({ id: "store-1" }),
    listSources: async () =>
      ["statement", "left-behind", "cv"].map((id) => ({
        source: {
          id,
          displayName: id === "cv" ? "cv.md" : "candidate-statement-2026-11-18-0123456789abcdef.md",
        },
        latestVersion: { id: `${id}-v1` },
      })),
    addFileSource: async (input: { knowledgeBaseId: string; displayName: string }) => {
      added.push(`${input.knowledgeBaseId}/${input.displayName}`);
      return {
        created: true,
        source: { id: "statement", knowledgeBaseId: input.knowledgeBaseId, displayName: "s" },
        latestVersion: { id: "statement-v1", mediaType: "text/markdown" },
      };
    },
  } as unknown as HostedKnowledgeIntake;
  app = await buildApi({
    ownerToken,
    application: {
      service,
      workspaceRoot: (workspaceId) => `/tenants/owner/workspaces/${workspaceId}`,
      enqueueRun: async () => undefined,
      budgetCeiling: { maxRounds: 5, maxCostUsd: 3, maxDurationMs: 1_800_000 },
      monthUsage: async () => [],
      knowledgeIntake: intake,
      factSuggestions: store,
      accomplishmentLedgers: { store: ledgers },
    },
  });
  return { added, cited, latest: () => latest };
}

afterEach(async () => {
  await app.close();
});

describe("fact suggestion routes", () => {
  it("lists pending suggestions and accepts one into a reviewed version citing the statement", async () => {
    const store = createMemoryFactSuggestionStore();
    await store.insert("owner", fixtureFactSuggestion("fsg_route00001", "Led a team of 8"));
    const harness = await build(store);

    const listed = await app.inject({ method: "GET", url: base, headers: { authorization } });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toMatchObject({ pending: 1, suggestions: [{ id: "fsg_route00001" }] });

    const accepted = await app.inject({
      method: "POST",
      url: `${base}/accept`,
      headers: { authorization },
      payload: { items: [{ id: "fsg_route00001" }] },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({
      applied: ["fsg_route00001"],
      stale: [],
      profile: { version: 5, status: "reviewed" },
    });
    expect(harness.added).toEqual([expect.stringMatching(/^kb-1\/candidate-statement-/u)]);
    // The statement of an attempt that failed earlier comes along, the CV is evidence already.
    expect(harness.cited).toEqual([["statement", "left-behind"]]);
    expect(harness.latest().profile.facts[0]?.value).toBe("Led a team of 8");
    expect(await store.get("owner", "fsg_route00001")).toMatchObject({
      status: "accepted",
      decision: { role: "candidate", memberId: "owner" },
    });

    const again = await app.inject({
      method: "POST",
      url: `${base}/accept`,
      headers: { authorization },
      payload: { items: [{ id: "fsg_route00001" }] },
    });
    expect(again.statusCode).toBe(404);
    expect(again.json()).toMatchObject({ error: { code: "suggestion_not_found" } });
  });

  it("brings the accomplishment list along to the version it saves (#4060)", async () => {
    const store = createMemoryFactSuggestionStore();
    await store.insert("owner", fixtureFactSuggestion("fsg_route00003", "Led a team of 8"));
    const ledgers = createMemoryAccomplishmentLedgerStore();
    const ledger = fixtureAccomplishmentLedger(1, 3);
    const profile = { id: "profile-1", version: 3, checksum: "3".repeat(64) };
    await ledgers.insert("owner", { ...ledger, profile });
    await build(store, ledgers);

    const accepted = await app.inject({
      method: "POST",
      url: `${base}/accept`,
      headers: { authorization },
      payload: { items: [{ id: "fsg_route00003" }] },
    });

    expect(accepted.statusCode).toBe(200);
    expect(await ledgers.forProfileVersion("owner", "profile-1", 5)).toMatchObject({
      version: 2,
      profile: { version: 5, checksum: "5".repeat(64) },
      entries: ledger.entries,
    });
  });

  it("rejects a suggestion and refuses an edit of another kind or a bad body", async () => {
    const store = createMemoryFactSuggestionStore();
    await store.insert("owner", fixtureFactSuggestion("fsg_route00002", "Led a team of 9"));
    await build(store);

    const wrongKind = await app.inject({
      method: "POST",
      url: `${base}/accept`,
      headers: { authorization },
      payload: { items: [{ id: "fsg_route00002", edit: { kind: "retire" } }] },
    });
    expect(wrongKind.statusCode).toBe(422);
    expect(wrongKind.json()).toMatchObject({ error: { code: "invalid_edit" } });

    const empty = await app.inject({
      method: "POST",
      url: `${base}/accept`,
      headers: { authorization },
      payload: { items: [] },
    });
    expect(empty.statusCode).toBe(400);

    const rejected = await app.inject({
      method: "POST",
      url: `${base}/fsg_route00002/reject`,
      headers: { authorization },
    });
    expect(rejected.statusCode).toBe(204);
    expect(await store.get("owner", "fsg_route00002")).toMatchObject({ status: "rejected" });
    const listed = await app.inject({
      method: "GET",
      url: `${base}?status=rejected`,
      headers: { authorization },
    });
    expect(listed.json()).toMatchObject({ pending: 0, suggestions: [{ status: "rejected" }] });
  });
});
