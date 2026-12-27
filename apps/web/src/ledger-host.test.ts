import { ApiRequestError } from "@draft-loop/client-core/api-client";
import { describe, expect, it } from "vitest";

import { hostOver } from "./host-test-support.js";
import { createLedger } from "./ledger-host.js";

const workspaceId = "owner";
const profileId = "profile-1";
const source = {
  storeId: "store-1",
  knowledgeBaseId: "ckb-1",
  sourceId: "source-1",
  versionId: "version-1",
  kind: "candidate-provided",
};
const stored = {
  schemaVersion: 1,
  id: "ledger-1",
  version: 1,
  createdAt: "2026-12-06T10:00:00.000Z",
  profile: { id: profileId, version: 3, checksum: "a".repeat(64) },
  entries: [
    {
      id: "e1",
      subjectId: "s1",
      roleFactIds: ["f-title"],
      action: { basis: "quoted", value: "Rebuilt billing", excerpt: "rebuilt billing", source },
      part: { basis: "quoted", value: "led", excerpt: "I led", source },
      scale: null,
      outcome: {
        basis: "inferred",
        value: "Faster invoices",
        readsFrom: { entryIds: [], factIds: ["f-title"] },
      },
      consequence: null,
      skills: [],
      strength: "stated-outcome",
    },
  ],
  patterns: [],
};

function ledgerOver(handlers: Parameters<typeof hostOver>[0]) {
  const { client, call, calls } = hostOver(handlers);
  return { ledger: createLedger(client, call), calls };
}

describe("the accomplishment ledger over HTTP", () => {
  it("reads the ledger with only what the screen shows", async () => {
    const { ledger } = ledgerOver({
      "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger": () => ({
        ledger: stored,
        stale: false,
        reviewedVersion: 3,
      }),
    });
    const result = await ledger.getLedger(workspaceId, profileId);
    const entry = result.view?.ledger?.entries[0];
    expect(entry?.action).toEqual({ value: "Rebuilt billing", quote: "rebuilt billing" });
    expect(entry?.outcome).toEqual({ value: "Faster invoices" });
    expect(entry?.scale).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain("source-1");
    expect(result.view?.ledger?.profileVersion).toBe(3);
  });

  it("marks the entries the service says another one repeats (#4058)", async () => {
    const [first] = stored.entries;
    const { ledger } = ledgerOver({
      "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger": () => ({
        ledger: { ...stored, entries: [first, { ...first, id: "e2" }] },
        repeatedEntryIds: ["e2"],
        stale: false,
      }),
    });
    const result = await ledger.getLedger(workspaceId, profileId);
    expect(result.view?.ledger?.entries.map((e) => e.repeated)).toEqual([undefined, true]);
  });

  it("answers an empty view when the profile has neither ledger nor build", async () => {
    const { ledger } = ledgerOver({
      "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger": () => {
        throw new ApiRequestError(404, "not_found", "No ledger of this profile.");
      },
    });
    const result = await ledger.getLedger(workspaceId, profileId);
    expect(result.view).toBe(null);
  });

  it("asks for an extension of the list when the screen says so (#3710)", async () => {
    const { ledger, calls } = ledgerOver({
      "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger": () => ({
        stale: false,
        reviewedVersion: 3,
        build: { status: "pending" },
      }),
    });
    await ledger.buildLedger(workspaceId, profileId);
    await ledger.extendLedger(workspaceId, profileId);
    expect(calls.map(({ input }) => input["body"])).toEqual([{}, { extend: true }]);
  });

  it("queues a build and shows it pending", async () => {
    const { ledger, calls } = ledgerOver({
      "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger": () => ({
        stale: false,
        reviewedVersion: 3,
        build: { status: "pending" },
      }),
    });
    const result = await ledger.buildLedger(workspaceId, profileId);
    expect(calls.map(({ operation }) => operation)).toEqual([
      "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger",
    ]);
    expect(result.view?.build).toEqual({ status: "pending" });
  });

  it("saves corrections and shows the candidate's words", async () => {
    const correctedLedger = {
      ...stored,
      version: 2,
      parentVersion: 1,
      entries: [
        {
          ...stored.entries[0],
          outcome: { basis: "stated", value: "Same day", statedAt: "2026-12-06T11:00:00.000Z" },
          review: { wrong: false, usage: "never-say", reviewedAt: "2026-12-06T11:00:00.000Z" },
        },
      ],
    };
    const { ledger, calls } = ledgerOver({
      "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger/corrections": () => ({
        ledger: correctedLedger,
        stale: false,
        reviewedVersion: 3,
      }),
    });
    const result = await ledger.correctLedger?.(workspaceId, profileId, 1, [
      { kind: "usage", entryId: "e1", usage: "never-say" },
    ]);
    expect(calls.map(({ operation }) => operation)).toEqual([
      "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger/corrections",
    ]);
    const entry = result?.view?.ledger?.entries[0];
    expect(entry?.outcome).toEqual({ value: "Same day", stated: true });
    expect(entry?.review).toEqual({ wrong: false, usage: "never-say" });
  });
  it("checks the list for contradictions with one call and keeps only what the screen shows", async () => {
    const { ledger, calls } = ledgerOver({
      "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger/contradictions": () => ({
        ledgerVersion: 1,
        checkedEntries: 2,
        contradictions: [{ entryIds: ["e1", "e2"], kinds: ["part"], question: "Which one?" }],
        model: "a-model",
        promptVersion: "v1",
        costUsd: 0.01,
      }),
    });
    const result = await ledger.checkContradictions?.(workspaceId, profileId);
    await ledger.checkContradictions?.(workspaceId, profileId, [["e1", "e2"]]);
    await ledger.checkContradictions?.(workspaceId, profileId, [], "e1");
    expect(calls.map(({ input }) => input["body"])).toEqual([
      {},
      { asked: [["e1", "e2"]] },
      { focus: "e1" },
    ]);
    expect(result).toEqual({
      workspaceId,
      profileId,
      ledgerVersion: 1,
      checkedEntries: 2,
      contradictions: [{ entryIds: ["e1", "e2"], kinds: ["part"], question: "Which one?" }],
    });
  });
});
