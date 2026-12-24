import { type ApiClient, ApiRequestError } from "@draft-loop/client-core/api-client";
import { createCapabilityPort } from "@draft-loop/ui/bridge";
import { describe, expect, it } from "vitest";
import { createHttpBridge } from "./http-bridge.js";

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

function portOver(handlers: Readonly<Record<string, () => unknown>>) {
  const calls: string[] = [];
  const bodies: unknown[] = [];
  const client: ApiClient = {
    call: async (operation, input) => {
      calls.push(operation);
      bodies.push((input as { readonly body?: unknown } | undefined)?.body);
      const handler = handlers[operation];
      if (handler === undefined) throw new Error(`unexpected call: ${operation}`);
      return (await handler()) as never;
    },
  } as ApiClient;
  return { port: createCapabilityPort(createHttpBridge({ client })), calls, bodies };
}

describe("the accomplishment ledger over HTTP", () => {
  it("reads the ledger with only what the screen shows", async () => {
    const { port } = portOver({
      "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger": () => ({
        ledger: stored,
        stale: false,
        reviewedVersion: 3,
      }),
    });
    const result = await port.execute({ type: "ledger.get", input: { workspaceId, profileId } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const entry = result.value.view?.ledger?.entries[0];
    expect(entry?.action).toEqual({ value: "Rebuilt billing", quote: "rebuilt billing" });
    expect(entry?.outcome).toEqual({ value: "Faster invoices" });
    expect(entry?.scale).toBeUndefined();
    expect(JSON.stringify(result.value)).not.toContain("source-1");
    expect(result.value.view?.ledger?.profileVersion).toBe(3);
  });

  it("marks the entries the service says another one repeats (#4058)", async () => {
    const [first] = stored.entries;
    const { port } = portOver({
      "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger": () => ({
        ledger: { ...stored, entries: [first, { ...first, id: "e2" }] },
        repeatedEntryIds: ["e2"],
        stale: false,
      }),
    });
    const result = await port.execute({ type: "ledger.get", input: { workspaceId, profileId } });
    expect(result.ok && result.value.view?.ledger?.entries.map((e) => e.repeated)).toEqual([
      undefined,
      true,
    ]);
  });

  it("answers an empty view when the profile has neither ledger nor build", async () => {
    const { port } = portOver({
      "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger": () => {
        throw new ApiRequestError(404, "not_found", "No ledger of this profile.");
      },
    });
    const result = await port.execute({ type: "ledger.get", input: { workspaceId, profileId } });
    expect(result.ok && result.value.view).toBe(null);
  });

  it("asks for an extension of the list when the screen says so (#3710)", async () => {
    const { port, bodies } = portOver({
      "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger": () => ({
        stale: false,
        reviewedVersion: 3,
        build: { status: "pending" },
      }),
    });
    await port.execute({ type: "ledger.build", input: { workspaceId, profileId } });
    await port.execute({
      type: "ledger.build",
      input: { workspaceId, profileId, extend: true },
    });
    expect(bodies).toEqual([{}, { extend: true }]);
  });

  it("queues a build and shows it pending", async () => {
    const { port, calls } = portOver({
      "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger": () => ({
        stale: false,
        reviewedVersion: 3,
        build: { status: "pending" },
      }),
    });
    const result = await port.execute({ type: "ledger.build", input: { workspaceId, profileId } });
    expect(calls).toEqual(["POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger"]);
    expect(result.ok && result.value.view?.build).toEqual({ status: "pending" });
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
    const { port, calls } = portOver({
      "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger/corrections": () => ({
        ledger: correctedLedger,
        stale: false,
        reviewedVersion: 3,
      }),
    });
    const result = await port.execute({
      type: "ledger.correct",
      input: {
        workspaceId,
        profileId,
        baseVersion: 1,
        corrections: [{ kind: "usage", entryId: "e1", usage: "never-say" }],
      },
    });
    expect(calls).toEqual([
      "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger/corrections",
    ]);
    const entry = result.ok ? result.value.view?.ledger?.entries[0] : undefined;
    expect(entry?.outcome).toEqual({ value: "Same day", stated: true });
    expect(entry?.review).toEqual({ wrong: false, usage: "never-say" });
  });
  it("checks the list for contradictions with one call and keeps only what the screen shows", async () => {
    const { port, calls, bodies } = portOver({
      "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger/contradictions": () => ({
        ledgerVersion: 1,
        checkedEntries: 2,
        contradictions: [{ entryIds: ["e1", "e2"], kinds: ["part"], question: "Which one?" }],
        model: "a-model",
        promptVersion: "v1",
        costUsd: 0.01,
      }),
    });
    expect(port.hasCapability("ledger.contradictions")).toBe(true);
    const result = await port.execute({
      type: "ledger.contradictions",
      input: { workspaceId, profileId },
    });
    await port.execute({
      type: "ledger.contradictions",
      input: { workspaceId, profileId, asked: [["e1", "e2"]] },
    });
    expect(calls.slice(0, 2)).toEqual([
      "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger/contradictions",
      "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/ledger/contradictions",
    ]);
    await port.execute({
      type: "ledger.contradictions",
      input: { workspaceId, profileId, focus: "e1" },
    });
    expect(bodies).toEqual([{}, { asked: [["e1", "e2"]] }, { focus: "e1" }]);
    expect(result.ok ? result.value : undefined).toEqual({
      workspaceId,
      profileId,
      ledgerVersion: 1,
      checkedEntries: 2,
      contradictions: [{ entryIds: ["e1", "e2"], kinds: ["part"], question: "Which one?" }],
    });
  });
});
