import {
  type ApiClient,
  ApiRequestError,
  type ApiSchemas,
} from "@draft-loop/client-core/api-client";
import {
  type BridgeCapability,
  type BridgeCommand,
  createCapabilityPort,
} from "@draft-loop/ui/bridge";
import { describe, expect, it, vi } from "vitest";
import { createHttpBridge, hostedBridgeCapabilities } from "./http-bridge.js";
import { syntheticBrief, syntheticRun } from "./test-fixtures.js";

const workspaceId = "owner";

/** Fictional applications in the API's shape; no real candidate or employer. */
const defaultApplication: ApiSchemas["Application"] = {
  id: "default",
  name: "Default application",
  nameChosen: false,
  status: "drafting",
  isDefault: true,
  jobMissing: false,
  archivedAt: null,
  folderId: null,
  createdAt: "2026-10-23T00:00:00.000Z",
  updatedAt: "2026-10-23T00:00:00.000Z",
  briefs: [],
  runs: [],
  chosenRunId: null,
  jobSourceKind: "pasted-text",
  suggestedName: null,
  exportCount: 0,
  nextStage: "start-review",
  modelProfiles: null,
  language: null,
};

const ledgerApplication: ApiSchemas["Application"] = {
  ...defaultApplication,
  id: "app-ledger",
  name: "Example Ledger platform engineer",
  nameChosen: true,
  isDefault: false,
  briefs: [
    { briefId: "brief-old", latestVersion: 1, status: "draft", createdAt: "2026-10-23T00:00:00Z" },
    { briefId: "brief-1", latestVersion: 2, status: "draft", createdAt: "2026-10-23T02:00:00Z" },
  ],
  runs: [
    {
      id: "run-2",
      state: "drafting",
      startedAt: "2026-10-23T03:00:00Z",
      updatedAt: "2026-10-23T03:00:00Z",
    },
    {
      id: "run-1",
      state: "awaiting-approval",
      startedAt: "2026-10-23T01:00:00Z",
      updatedAt: "2026-10-23T01:00:00Z",
    },
  ],
  chosenRunId: "run-1",
  exportCount: 1,
};

const opportunity: ApiSchemas["Opportunity"] = {
  workspaceId,
  checksum: "a".repeat(64),
  brief: syntheticBrief as ApiSchemas["Opportunity"]["brief"],
};

const catalog: ApiSchemas["ModelCatalog"] = {
  models: [
    {
      id: "economy-anthropic-author",
      version: 1,
      company: "anthropic",
      model: "claude-sonnet-5-5",
      tier: "economy",
      roles: ["author"],
      qualityStatus: "unvalidated",
      testingOnly: false,
      defaultEffort: "low",
      effortLevels: ["low", "medium", "high", "xhigh", "max"],
      pricing: {
        inputUsdPerMillion: 2,
        outputUsdPerMillion: 10,
        cacheReadUsdPerMillion: 0.2,
        cacheWriteUsdPerMillion: 4,
        maxInputTokens: 1_000_000,
      },
    },
    {
      id: "standard-openai-critic",
      version: 2,
      company: "openai",
      model: "gpt-6.1-sol",
      tier: "standard",
      roles: ["critic"],
      qualityStatus: "unvalidated",
      testingOnly: false,
      defaultEffort: "low",
      effortLevels: ["low", "medium", "high", "xhigh", "max"],
      pricing: {
        inputUsdPerMillion: 2,
        outputUsdPerMillion: 10,
        cacheReadUsdPerMillion: 0.1,
        cacheWriteUsdPerMillion: 2.5,
        maxInputTokens: 272_000,
      },
    },
  ],
  presets: [
    {
      id: "balanced",
      label: "Balanced",
      tier: "standard",
      author: { id: "economy-anthropic-author", version: 6 },
      critic: { id: "balanced-openai-critic", version: 1 },
    },
  ],
  defaultPresetId: "balanced",
  localModels: ["qwen3:32b"],
};

type Handler = (input: Record<string, unknown>) => unknown;

/** A client that answers only the operations a test scripts and records every call. */
function scriptedClient(handlers: Readonly<Record<string, Handler>>) {
  const calls: { operation: string; input: Record<string, unknown> }[] = [];
  const client: ApiClient = {
    call: async (operation, input) => {
      calls.push({ operation, input: input as Record<string, unknown> });
      const handler = handlers[operation];
      if (handler === undefined) throw new Error(`unexpected call: ${operation}`);
      return (await handler(input as Record<string, unknown>)) as never;
    },
  };
  return { client, calls };
}

function portOver(
  handlers: Readonly<Record<string, Handler>>,
  onRefusal = vi.fn(),
  onSucceeded = vi.fn(),
) {
  const { client, calls } = scriptedClient(handlers);
  const port = createCapabilityPort(
    createHttpBridge({ client, onRefusal, onSucceeded, idempotencyKey: () => "run-key-0001" }),
  );
  return { port, calls, onRefusal, onSucceeded };
}

const listed = () => ({ applications: [defaultApplication, ledgerApplication] });

describe("the shared screens' commands over HTTP", () => {
  it("advertises only what the hosted service serves, and answers anything else unavailable", async () => {
    const { port, calls } = portOver({});

    expect(port.capabilities).toEqual([...hostedBridgeCapabilities]);
    // A command only an older screen would send.
    const retired = "knowledge.open" as BridgeCapability;
    expect(port.hasCapability(retired)).toBe(false);
    const result = await port.execute({ type: retired, input: {} } as BridgeCommand);

    expect(result).toMatchObject({ ok: false, error: { code: "capability-unavailable" } });
    expect(calls).toEqual([]);
  });

  it("lists applications in the desktop's summary, with run counts, the newest run and the chosen run's number", async () => {
    const { port } = portOver({ "GET /v1/workspaces/{workspaceId}/applications": listed });

    const result = await port.execute({ type: "application.list", input: { workspaceId } });

    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applications[1]).toMatchObject({
      id: "app-ledger",
      runCount: 2,
      briefCount: 2,
      exportCount: 1,
      latestRunId: "run-2",
      chosenRun: { runId: "run-1", runNumber: 1 },
      jobSourceKind: "pasted-text",
    });
    expect(result.value.applications[0]).not.toHaveProperty("chosenRun");
    expect(result.value.applications[1]).not.toHaveProperty("latestRunEnded");
  });

  it("marks an application whose newest run stopped, so Home points to a new review", async () => {
    const stopped = {
      ...ledgerApplication,
      runs: ledgerApplication.runs.map((run) =>
        run.id === "run-2" ? { ...run, state: "stopped" } : run,
      ),
    };
    const { port } = portOver({
      "GET /v1/workspaces/{workspaceId}/applications": () => ({ applications: [stopped] }),
    });

    const result = await port.execute({ type: "application.list", input: { workspaceId } });

    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applications[0]).toMatchObject({ latestRunEnded: true });
  });

  it("creates an application from pasted text, or from a job page address with its approval", async () => {
    const { port, calls } = portOver({
      "GET /v1/workspaces/{workspaceId}/applications": listed,
      "POST /v1/workspaces/{workspaceId}/applications": () => ledgerApplication,
    });

    const created = await port.execute({
      type: "application.create",
      input: { workspaceId, name: "Example Ledger", jobText: "Platform Engineer" },
    });
    const address = await port.execute({
      type: "application.create",
      input: {
        workspaceId,
        name: "Example",
        jobUrl: "https://jobs.example.test/1",
        jobUrlApproved: true,
      },
    });

    expect(created).toMatchObject({
      ok: true,
      value: { workspaceId, application: { id: "app-ledger" } },
    });
    // The address is first looked up among the kept applications, then created.
    expect(calls.map(({ operation }) => operation)).toEqual([
      "POST /v1/workspaces/{workspaceId}/applications",
      "GET /v1/workspaces/{workspaceId}/applications",
      "POST /v1/workspaces/{workspaceId}/applications",
    ]);
    expect(calls[0]?.input).toMatchObject({
      body: { name: "Example Ledger", jobText: "Platform Engineer" },
    });
    expect(address).toMatchObject({ ok: true, value: { application: { id: "app-ledger" } } });
    expect(calls[2]?.input).toMatchObject({
      body: { name: "Example", jobUrl: "https://jobs.example.test/1", jobUrlApproved: true },
    });
  });

  it("opens the application already kept for the same job page instead of creating one (#2942)", async () => {
    const kept: ApiSchemas["Application"] = {
      ...ledgerApplication,
      id: "app-kept",
      jobSourceKind: "approved-url",
      briefs: [],
      runs: [],
      chosenRunId: null,
    };
    const archived = { ...kept, id: "app-archived", archivedAt: "2026-11-01T00:00:00Z" };
    const { port, calls } = portOver({
      "GET /v1/workspaces/{workspaceId}/applications": () => ({
        applications: [defaultApplication, ledgerApplication, archived, kept],
      }),
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job": () => ({
        origin: "url",
        text: null,
        url: "https://Jobs.example.test/1/",
      }),
      "POST /v1/workspaces/{workspaceId}/applications": () => ledgerApplication,
    });

    const again = await port.execute({
      type: "application.create",
      input: {
        workspaceId,
        name: "Example again",
        jobUrl: "https://jobs.example.test/1#apply",
        jobUrlApproved: true,
      },
    });
    const other = await port.execute({
      type: "application.create",
      input: {
        workspaceId,
        name: "Another",
        jobUrl: "https://jobs.example.test/2",
        jobUrlApproved: true,
      },
    });

    expect(again).toMatchObject({ ok: true, value: { application: { id: "app-kept" } } });
    expect(other).toMatchObject({ ok: true, value: { application: { id: "app-ledger" } } });
    // Only the kept page's job is read: pasted-text and archived applications are skipped.
    const jobReads = calls.filter(({ operation }) => operation.endsWith("/job"));
    expect(jobReads.map(({ input }) => input.path)).toEqual([
      { workspaceId, applicationId: "app-kept" },
      { workspaceId, applicationId: "app-kept" },
    ]);
    expect(calls.filter(({ operation }) => operation.startsWith("POST"))).toHaveLength(1);
  });

  it("extracts an application's job page by its kept approval, never by an address it names", async () => {
    const { port, calls } = portOver({
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}": () => ledgerApplication,
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job": () => ({
        origin: "url",
        text: null,
        url: "https://jobs.example.test/1",
      }),
      "POST /v1/workspaces/{workspaceId}/opportunities": () => {
        throw new Error("stop after the request");
      },
    });

    await port.execute({
      type: "opportunity.create",
      input: {
        workspaceId,
        applicationId: "app-ledger",
        sources: [{ id: "job", kind: "workspace-job-description", classification: "job-posting" }],
        providerTransmissionApproved: true,
      },
    });

    const created = calls.find(
      ({ operation }) => operation === "POST /v1/workspaces/{workspaceId}/opportunities",
    );
    expect(created?.input).toMatchObject({
      body: {
        applicationId: "app-ledger",
        sources: [
          {
            id: "job",
            kind: "approved-url",
            classification: "job-posting",
            url: "https://jobs.example.test/1",
            approved: true,
          },
        ],
      },
    });
  });

  it("extracts a job page the person pasted from that text, without fetching the page again", async () => {
    const { port, calls } = portOver({
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}": () => ledgerApplication,
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job": () => ({
        origin: "url",
        text: "Senior engineer. Build the exchange core.",
        url: "https://jobs.example.test/1",
        copySource: "pasted",
      }),
      "POST /v1/workspaces/{workspaceId}/opportunities": () => {
        throw new Error("stop after the request");
      },
    });

    await port.execute({
      type: "opportunity.create",
      input: {
        workspaceId,
        applicationId: "app-ledger",
        sources: [{ id: "job", kind: "workspace-job-description", classification: "job-posting" }],
        providerTransmissionApproved: true,
      },
    });

    const created = calls.find(
      ({ operation }) => operation === "POST /v1/workspaces/{workspaceId}/opportunities",
    );
    expect(created?.input).toMatchObject({
      body: {
        sources: [
          {
            id: "job",
            kind: "pasted-content",
            content: "Senior engineer. Build the exchange core.",
          },
        ],
      },
    });
  });

  it("creates an application from an attached job file, sent as raw bytes with its type", async () => {
    const { port, calls } = portOver({
      "POST /v1/workspaces/{workspaceId}/applications/from-file": () => ledgerApplication,
    });
    const bytes = new TextEncoder().encode("Platform Engineer");

    const created = await port.execute({
      type: "application.create",
      input: {
        workspaceId,
        name: "Example Ledger",
        jobFile: { name: "role.md", mediaType: "text/markdown", bytes },
      },
    });

    expect(created).toMatchObject({ ok: true, value: { application: { id: "app-ledger" } } });
    expect(calls).toHaveLength(1);
    const input = calls[0]?.input as { query: unknown; body: Blob; contentType: string };
    expect(input.query).toEqual({ name: "Example Ledger", fileName: "role.md" });
    expect(input.contentType).toBe("text/markdown");
    expect(new Uint8Array(await input.body.arrayBuffer())).toEqual(bytes);
  });

  it("renames, archives, pairs and chooses a run through the application routes", async () => {
    const { port, calls } = portOver({
      "PATCH /v1/workspaces/{workspaceId}/applications/{applicationId}": () => ledgerApplication,
      "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/models": () =>
        ledgerApplication,
      "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/chosen-run": () =>
        ledgerApplication,
    });
    const applicationId = "app-ledger";

    for (const command of [
      { type: "application.rename", input: { workspaceId, applicationId, name: "Ledger" } },
      { type: "application.archive", input: { workspaceId, applicationId, archived: true } },
      {
        type: "application.set-models",
        input: { workspaceId, applicationId, modelProfiles: null },
      },
      { type: "application.choose-run", input: { workspaceId, applicationId, runId: "run-1" } },
    ] as const) {
      expect((await port.execute(command)).ok).toBe(true);
    }
    expect(calls.map(({ input }) => input.body)).toEqual([
      { name: "Ledger" },
      { archived: true },
      { modelProfiles: null },
      { runId: "run-1" },
    ]);
  });

  it("reads the default application's job when none is named", async () => {
    const { port, calls } = portOver({
      "GET /v1/workspaces/{workspaceId}/applications": listed,
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job": () => ({
        origin: "pasted-text",
        text: "Platform Engineer",
        url: null,
        savedAt: null,
        copySource: null,
        earlier: null,
      }),
    });

    const result = await port.execute({ type: "application.job", input: { workspaceId } });

    expect(result).toEqual({
      ok: true,
      value: {
        workspaceId,
        origin: "pasted-text",
        text: "Platform Engineer",
        truncated: false,
        url: null,
        savedAt: null,
        copySource: null,
        earlier: null,
      },
    });
    expect(calls[1]?.input).toMatchObject({ path: { applicationId: "default" } });
  });

  it("saves a pasted copy of the application's job page", async () => {
    const saved = {
      origin: "url",
      text: "Platform Engineer",
      url: "https://jobs.example.test/1",
      savedAt: "2030-01-05T00:00:00.000Z",
      copySource: "pasted",
      earlier: null,
    };
    const { port, calls } = portOver({
      "GET /v1/workspaces/{workspaceId}/applications": listed,
      "POST /v1/workspaces/{workspaceId}/applications/{applicationId}/job/copy": () => saved,
    });

    const result = await port.execute({
      type: "application.job-copy",
      input: { workspaceId, text: "Platform Engineer" },
    });

    expect(result).toEqual({ ok: true, value: { workspaceId, ...saved, truncated: false } });
    expect(calls[1]?.input).toMatchObject({
      path: { applicationId: "default" },
      body: { text: "Platform Engineer" },
    });
  });

  it("replaces the application's job with edited text, an approved address or a file", async () => {
    const replaced = {
      origin: "pasted-text",
      text: "Platform Engineer, edited",
      url: null,
      savedAt: null,
      copySource: null,
      earlier: null,
    };
    const { port, calls } = portOver({
      "GET /v1/workspaces/{workspaceId}/applications": listed,
      "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/job": () => replaced,
      "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/job/from-file": () => replaced,
    });

    const text = await port.execute({
      type: "application.job-replace",
      input: { workspaceId, jobText: "Platform Engineer, edited" },
    });
    await port.execute({
      type: "application.job-replace",
      input: { workspaceId, jobUrl: "https://jobs.example.test/2" },
    });
    await port.execute({
      type: "application.job-replace",
      input: {
        workspaceId,
        jobFile: {
          name: "job.md",
          mediaType: "text/markdown",
          bytes: new Uint8Array([35, 32, 74]),
        },
      },
    });

    expect(text).toEqual({ ok: true, value: { workspaceId, ...replaced, truncated: false } });
    const puts = calls.filter((call) => call.operation.startsWith("PUT"));
    expect(puts.map((call) => call.input)).toMatchObject([
      { path: { applicationId: "default" }, body: { jobText: "Platform Engineer, edited" } },
      { body: { jobUrl: "https://jobs.example.test/2", jobUrlApproved: true } },
      { query: { fileName: "job.md" }, contentType: "text/markdown" },
    ]);
  });

  it("creates, reads, lists, edits and reviews a brief, projected as the desktop projects it", async () => {
    const { port, calls } = portOver({
      "POST /v1/workspaces/{workspaceId}/opportunities": () => opportunity,
      "GET /v1/workspaces/{workspaceId}/opportunities/{briefId}": ({ query }) => {
        const version = (query as { version?: number } | undefined)?.version ?? 2;
        return {
          ...opportunity,
          brief: {
            ...opportunity.brief,
            version,
            priorVersion: version === 1 ? null : version - 1,
          },
        };
      },
      "GET /v1/workspaces/{workspaceId}/opportunities/{briefId}/versions": () => ({
        versions: [
          { version: 1, status: "draft", createdAt: "2026-10-23T00:00:00Z", reviewedAt: null },
          { version: 2, status: "draft", createdAt: "2026-10-23T00:00:00Z", reviewedAt: null },
        ],
      }),
      "PATCH /v1/workspaces/{workspaceId}/opportunities/{briefId}": () => opportunity,
      "POST /v1/workspaces/{workspaceId}/opportunities/{briefId}/review": () => opportunity,
    });
    const source = {
      id: "job-posting",
      kind: "pasted-content",
      classification: "job-posting",
      content: "Platform Engineer at Example Ledger",
    } as const;

    const created = await port.execute({
      type: "opportunity.create",
      input: { workspaceId, sources: [source], applicationId: "app-ledger" },
    });
    const listedVersions = await port.execute({
      type: "opportunity.list",
      input: { workspaceId, briefId: "brief-1" },
    });
    const edited = await port.execute({
      type: "opportunity.edit",
      input: {
        workspaceId,
        briefId: "brief-1",
        expectedVersion: 2,
        patch: { candidateEmployer: "Example Ledger" },
      },
    });
    const reviewed = await port.execute({
      type: "opportunity.review",
      input: { workspaceId, briefId: "brief-1", expectedVersion: 2 },
    });

    if (!created.ok) throw new Error(created.error.message);
    expect(created.value).toMatchObject({
      workspaceId,
      briefId: "brief-1",
      version: 2,
      checksum: "a".repeat(64),
      role: { value: "Platform Engineer", sourceIds: ["job-posting"] },
      requirements: [{ id: "req-1", priority: "critical" }],
    });
    expect(calls[0]?.input).toMatchObject({
      body: { sources: [source], applicationId: "app-ledger" },
    });
    expect(listedVersions.ok && listedVersions.value.versions).toHaveLength(2);
    expect(calls.slice(2, 4).map(({ input }) => input.query)).toEqual([
      { version: 1 },
      { version: 2 },
    ]);
    expect(edited.ok && reviewed.ok).toBe(true);
  });

  it("refuses a job page or file source, which needs the desktop", async () => {
    const { port, calls } = portOver({});

    const result = await port.execute({
      type: "opportunity.create",
      input: {
        workspaceId,
        sources: [
          {
            id: "job-page",
            kind: "approved-url",
            classification: "job-posting",
            url: "https://jobs.example.test/1",
            approved: true,
          },
        ],
      },
    });

    expect(result).toMatchObject({ ok: false, error: { code: "operation-failed" } });
    expect(calls).toEqual([]);
  });

  it("summarizes an application's newest brief, or answers none before the first", async () => {
    const { port, calls } = portOver({
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}": ({ path }) =>
        (path as { applicationId: string }).applicationId === "app-ledger"
          ? ledgerApplication
          : defaultApplication,
      "GET /v1/workspaces/{workspaceId}/opportunities/{briefId}": () => opportunity,
    });

    const latest = await port.execute({
      type: "opportunity.latest",
      input: { workspaceId, applicationId: "app-ledger" },
    });
    const none = await port.execute({
      type: "opportunity.latest",
      input: { workspaceId, applicationId: "default" },
    });

    expect(latest).toEqual({
      ok: true,
      value: {
        workspaceId,
        briefId: "brief-1",
        version: 2,
        status: "draft",
        requirementCount: 1,
        criticalCount: 1,
        responsibilityCount: 1,
      },
    });
    expect(calls[1]?.input).toMatchObject({ path: { briefId: "brief-1" } });
    expect(none).toEqual({ ok: true, value: null });
  });

  it("says a newest brief is still being extracted, and creates one that says so", async () => {
    const { port } = portOver({
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}": () => ledgerApplication,
      "GET /v1/workspaces/{workspaceId}/opportunities/{briefId}": () => ({
        ...opportunity,
        extraction: "pending",
      }),
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job": () => ({
        text: "Fictional Platform Engineer role at Example Ledger",
      }),
      "POST /v1/workspaces/{workspaceId}/opportunities": () => ({
        ...opportunity,
        extraction: "pending",
      }),
    });

    const latest = await port.execute({
      type: "opportunity.latest",
      input: { workspaceId, applicationId: "app-ledger" },
    });
    const created = await port.execute({
      type: "opportunity.create",
      input: {
        workspaceId,
        applicationId: "app-ledger",
        sources: [
          {
            id: "workspace-job-description",
            kind: "workspace-job-description",
            classification: "job-posting",
          },
        ],
      },
    });

    expect(latest).toMatchObject({ ok: true, value: { extraction: "pending" } });
    expect(created).toMatchObject({ ok: true, value: { extraction: "pending" } });
  });

  it("begins a run with an idempotency key and a chosen career profile, reading queued work as drafting", async () => {
    const { port, calls } = portOver({
      "POST /v1/workspaces/{workspaceId}/runs": () => ({
        ...syntheticRun,
        state: "collecting",
        round: 0,
      }),
    });

    const result = await port.execute({
      type: "run.start",
      input: {
        workspaceId,
        applicationId: "app-ledger",
        opportunityBrief: { briefId: "brief-1", version: 2 },
      },
    });
    const withProfile = await port.execute({
      type: "run.start",
      input: { workspaceId, candidateProfile: { profileId: "profile-1", version: 1 } },
    });

    expect(result).toEqual({
      ok: true,
      value: { workspaceId, runId: "run-1", state: "drafting", round: 0, approval: "pending" },
    });
    expect(calls[0]?.input).toEqual({
      path: { workspaceId },
      header: { "idempotency-key": "run-key-0001" },
      body: { applicationId: "app-ledger", opportunityBrief: { briefId: "brief-1", version: 2 } },
    });
    expect(withProfile).toMatchObject({ ok: true, value: { runId: "run-1" } });
    expect(calls[1]?.input).toMatchObject({
      body: { candidateProfile: { profileId: "profile-1", version: 1 } },
    });
  });

  it("reads the workspace's newest run when none is named, and no run before the first", async () => {
    const { port, calls } = portOver({
      "GET /v1/workspaces/{workspaceId}/applications": listed,
      "GET /v1/workspaces/{workspaceId}/runs/{runId}": ({ path }) => ({
        ...syntheticRun,
        runId: (path as { runId: string }).runId,
      }),
    });
    const empty = portOver({
      "GET /v1/workspaces/{workspaceId}/applications": () => ({
        applications: [defaultApplication],
      }),
    });

    const newest = await port.execute({ type: "run.status", input: { workspaceId } });
    const none = await empty.port.execute({ type: "run.status", input: { workspaceId } });

    expect(newest).toMatchObject({ ok: true, value: { runId: "run-2", state: "reviewing" } });
    expect(calls[1]?.input).toMatchObject({ path: { runId: "run-2" } });
    expect(none).toEqual({
      ok: true,
      value: { workspaceId, runId: null, state: "collecting", round: 0, approval: "pending" },
    });
  });

  it("pauses, resumes and stops a run, resuming with its own idempotency key", async () => {
    const answer = () => syntheticRun;
    const { port, calls } = portOver({
      "POST /v1/workspaces/{workspaceId}/runs/{runId}/pause": answer,
      "POST /v1/workspaces/{workspaceId}/runs/{runId}/resume": answer,
      "POST /v1/workspaces/{workspaceId}/runs/{runId}/stop": answer,
    });

    for (const type of ["run.pause", "run.resume", "run.stop"] as const) {
      expect((await port.execute({ type, input: { workspaceId, runId: "run-1" } })).ok).toBe(true);
    }
    expect(calls.map(({ operation }) => operation.split("/").at(-1))).toEqual([
      "pause",
      "resume",
      "stop",
    ]);
    expect(calls[1]?.input).toMatchObject({ header: { "idempotency-key": "run-key-0001" } });
  });

  it("lists a company's models and the profiles the hosted service runs, from its catalog", async () => {
    const { port, calls } = portOver({ "GET /v1/model-catalog": () => catalog });

    const models = await port.execute({ type: "models.list", input: { provider: "anthropic" } });
    const local = await port.execute({ type: "models.list", input: { provider: "local" } });
    const support = await port.execute({ type: "models.profile-support", input: { workspaceId } });
    const independence = await port.execute({
      type: "models.preview-independence",
      input: {
        author: { company: "anthropic", modelId: "claude-sonnet-5-5" },
        critic: { company: "openai", modelId: "gpt-6.1-sol" },
      },
    });

    expect(models).toMatchObject({
      ok: true,
      value: { provider: "anthropic", models: [{ id: "claude-sonnet-5-5" }] },
    });
    expect(local).toMatchObject({
      ok: true,
      value: { provider: "local", models: [{ id: "qwen3:32b" }] },
    });
    expect(support).toEqual({
      ok: true,
      value: {
        workspaceId,
        authModes: { anthropic: "api-key", openai: "api-key" },
        profiles: [
          { id: "economy-anthropic-author", version: 1, supported: true },
          { id: "standard-openai-critic", version: 2, supported: true },
        ],
        presetIds: ["balanced"],
      },
    });
    expect(independence).toMatchObject({ ok: true, value: { lineagesDistinct: true } });
    expect(calls).toHaveLength(3);
  });

  it("passes an API refusal on with its message, and its own code to the shell", async () => {
    const credits = new ApiRequestError(
      402,
      "credits_insufficient",
      "Not enough credits for this run.",
    );
    const { port, onRefusal } = portOver({
      "POST /v1/workspaces/{workspaceId}/runs": () => {
        throw credits;
      },
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}": () => {
        throw new ApiRequestError(404, "not_found", "No such application.");
      },
    });

    const refused = await port.execute({ type: "run.start", input: { workspaceId } });
    const missing = await port.execute({
      type: "application.get",
      input: { workspaceId, applicationId: "missing" },
    });

    expect(refused).toEqual({
      ok: false,
      error: {
        code: "operation-failed",
        message: "Not enough credits for this run.",
        capability: "run.start",
      },
    });
    expect(onRefusal).toHaveBeenCalledWith(credits, "run.start");
    expect(missing).toMatchObject({
      ok: false,
      error: { code: "not-found", message: "No such application." },
    });
  });

  it("tells the shell which command succeeded, so a resolved refusal can go", async () => {
    const { port, onSucceeded } = portOver({
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}": () => defaultApplication,
    });

    await port.execute({
      type: "application.get",
      input: { workspaceId, applicationId: defaultApplication.id },
    });

    expect(onSucceeded).toHaveBeenCalledWith("application.get");
  });

  it("loads the review the server projects, for the workspace on screen or the one named", async () => {
    const projected = { workspaceId: "candidate-7", runId: "pending", state: "collecting" };
    const { client, calls } = scriptedClient({
      "GET /v1/workspaces/{workspaceId}/review-state": () => projected,
    });
    const bridge = createHttpBridge({ client, workspaceId: "candidate-7" });

    const onScreen = await bridge.invoke({
      type: "review.load",
      input: { applicationId: "app-ledger" },
    });
    const owners = await bridge.invoke({
      type: "review.load",
      input: { workspaceId, runId: "run-1" },
    });

    // A candidate record keeps the server's name; the owner token's fixed workspace reads in words.
    expect(onScreen).toEqual({ ok: true, value: projected });
    expect(owners).toEqual({ ok: true, value: { ...projected, workspaceName: "Your workspace" } });
    expect(calls).toEqual([
      {
        operation: "GET /v1/workspaces/{workspaceId}/review-state",
        input: {
          path: { workspaceId: "candidate-7" },
          query: { applicationId: "app-ledger" },
        },
      },
      {
        operation: "GET /v1/workspaces/{workspaceId}/review-state",
        input: { path: { workspaceId }, query: { runId: "run-1" } },
      },
    ]);
  });

  it("titles the record on screen by the name the shell gives it, read on each load (#3197)", async () => {
    const projected = { workspaceId: "default-record", runId: "pending", state: "collecting" };
    const { client } = scriptedClient({
      "GET /v1/workspaces/{workspaceId}/review-state": () => projected,
    });
    let name = "My job search";
    const bridge = createHttpBridge({
      client,
      workspaceId: "default-record",
      workspaceName: () => name,
    });

    const first = await bridge.invoke({ type: "review.load", input: {} });
    name = "Product roles 2026";
    const renamed = await bridge.invoke({ type: "review.load", input: {} });

    expect(first).toEqual({ ok: true, value: { ...projected, workspaceName: "My job search" } });
    expect(renamed).toEqual({
      ok: true,
      value: { ...projected, workspaceName: "Product roles 2026" },
    });
  });

  it("starts a review from the application's reviewed brief, then loads its new run", async () => {
    const reviewed: ApiSchemas["Application"] = {
      ...ledgerApplication,
      briefs: [
        {
          briefId: "brief-old",
          latestVersion: 1,
          status: "reviewed",
          createdAt: "2026-10-23T00:00:00Z",
        },
        {
          briefId: "brief-1",
          latestVersion: 3,
          status: "reviewed",
          createdAt: "2026-10-23T02:00:00Z",
        },
      ],
    };
    const projected = { workspaceId, runId: "run-3", state: "drafting" };
    const { client, calls } = scriptedClient({
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}": () => reviewed,
      "POST /v1/workspaces/{workspaceId}/runs": () => syntheticRun,
      "GET /v1/workspaces/{workspaceId}/review-state": () => projected,
    });
    const bridge = createHttpBridge({ client, idempotencyKey: () => "run-key-0002" });

    const started = await bridge.invoke({
      type: "review.dispatch",
      input: {
        workspaceId,
        runId: "pending",
        applicationId: "app-ledger",
        action: { type: "start", candidateProfile: { profileId: "career", version: 2 } },
      },
    });

    expect(started).toEqual({
      ok: true,
      value: { ...projected, workspaceName: "Your workspace" },
    });
    expect(calls.slice(1)).toEqual([
      {
        operation: "POST /v1/workspaces/{workspaceId}/runs",
        input: {
          path: { workspaceId },
          header: { "idempotency-key": "run-key-0002" },
          body: {
            applicationId: "app-ledger",
            opportunityBrief: { briefId: "brief-1", version: 3 },
            candidateProfile: { profileId: "career", version: 2 },
          },
        },
      },
      {
        operation: "GET /v1/workspaces/{workspaceId}/review-state",
        input: { path: { workspaceId }, query: { applicationId: "app-ledger" } },
      },
    ]);
  });

  it("turns autopilot on before a simple-path start", async () => {
    const reviewed: ApiSchemas["Application"] = {
      ...ledgerApplication,
      briefs: [
        {
          briefId: "brief-1",
          latestVersion: 3,
          status: "reviewed",
          createdAt: "2026-10-23T02:00:00Z",
        },
      ],
    };
    const { client, calls } = scriptedClient({
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}": () => reviewed,
      "PUT /v1/workspaces/{workspaceId}/autopilot": () => ({ enabled: true }),
      "POST /v1/workspaces/{workspaceId}/runs": () => syntheticRun,
      "GET /v1/workspaces/{workspaceId}/review-state": () => ({
        workspaceId,
        runId: "run-3",
        state: "drafting",
      }),
    });
    const bridge = createHttpBridge({ client, idempotencyKey: () => "run-key-0003" });

    await bridge.invoke({
      type: "review.dispatch",
      input: {
        workspaceId,
        runId: "pending",
        applicationId: "app-ledger",
        action: { type: "start", autopilot: true },
      },
    });

    expect(calls.map((call) => call.operation).slice(1, 3)).toEqual([
      "PUT /v1/workspaces/{workspaceId}/autopilot",
      "POST /v1/workspaces/{workspaceId}/runs",
    ]);
    expect(calls[1]?.input).toEqual({ path: { workspaceId }, body: { enabled: true } });
  });

  it("refuses a start without reviewed requirements", async () => {
    const { client, calls } = scriptedClient({
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}": () => ledgerApplication,
    });
    const bridge = createHttpBridge({ client });

    const unreviewed = await bridge.invoke({
      type: "review.dispatch",
      input: {
        workspaceId,
        runId: "run-1",
        applicationId: "app-ledger",
        action: { type: "start" },
      },
    });

    expect(unreviewed).toMatchObject({
      ok: false,
      error: { message: "Review this application's requirements first." },
    });
    expect(calls.map(({ operation }) => operation)).toEqual([
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}",
    ]);
  });

  it("answers a review of a run the application does not hold as not found", async () => {
    const { port } = portOver({
      "GET /v1/workspaces/{workspaceId}/review-state": () => {
        throw new ApiRequestError(
          404,
          "not_found",
          "That run does not belong to this application.",
        );
      },
    });

    const result = await port.execute({
      type: "review.load",
      input: { applicationId: "app-ledger", runId: "run-elsewhere" },
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: "not-found", message: "That run does not belong to this application." },
    });
  });

  it("changes the workspace's models over the API, refusing what the gateway cannot route", async () => {
    const changed = {
      id: "workspace-0b5c",
      language: "en",
      requiredSections: ["Experience"],
      maxRounds: 2,
      author: { company: "openai", model: "gpt-6.1-sol" },
      critic: { company: "anthropic", model: "claude-sonnet-5-5" },
      fixtureMode: true,
      autopilot: true,
      knowledgeBaseIds: [],
    } as ApiSchemas["Workspace"];
    const { port, calls } = portOver({
      "PATCH /v1/workspaces/{workspaceId}/models": () => changed,
    });
    const selection = {
      workspaceId,
      authorCompany: "openai",
      authorModel: "gpt-6.1-sol",
      criticCompany: "anthropic",
      criticModel: "claude-sonnet-5-5",
    } as const;

    const result = await port.execute({ type: "workspace.configure-models", input: selection });
    const local = await port.execute({
      type: "workspace.configure-models",
      input: { ...selection, authorCompany: "local", localEndpoint: "http://127.0.0.1:11434" },
    });

    expect(result).toEqual({
      ok: true,
      value: {
        workspaceId,
        authorCompany: "openai",
        authorModel: "gpt-6.1-sol",
        criticCompany: "anthropic",
        criticModel: "claude-sonnet-5-5",
        localEndpoint: null,
      },
    });
    expect(calls).toEqual([
      {
        operation: "PATCH /v1/workspaces/{workspaceId}/models",
        input: {
          path: { workspaceId },
          body: {
            author: { company: "openai", model: "gpt-6.1-sol" },
            critic: { company: "anthropic", model: "claude-sonnet-5-5" },
          },
        },
      },
    ]);
    expect(local).toMatchObject({ ok: false, error: { code: "operation-failed" } });

    // A local model with no address of its own runs on the service's endpoint.
    await port.execute({
      type: "workspace.configure-models",
      input: { ...selection, authorCompany: "local", authorModel: "qwen3:32b" },
    });
    expect(calls.at(-1)?.input).toMatchObject({
      body: { author: { company: "local", model: "qwen3:32b" } },
    });
  });

  it("reads an exact earlier policy version by checksum, never the template", async () => {
    const earlier = {
      checksum: "e".repeat(64),
      version: `sha256:${"e".repeat(12)}`,
      createdAt: "2026-10-22T08:00:00.000Z",
      priorChecksum: null,
      content: "# Writing policy\n\nAn earlier rule.",
    };
    const { port, calls } = portOver({
      "GET /v1/workspaces/{workspaceId}/writing-policy/versions/{checksum}": (input) => {
        const { checksum } = (input as { path: { checksum: string } }).path;
        if (checksum !== earlier.checksum) {
          throw new ApiRequestError(404, "not_found", "No such version.");
        }
        return earlier;
      },
      "GET /v1/writing-policy-template": () => ({ content: "# Default CV writing policy\n" }),
    });

    const found = await port.execute({
      type: "writing-policy.read",
      input: { workspaceId, checksum: earlier.checksum },
    });
    const missing = await port.execute({
      type: "writing-policy.read",
      input: { workspaceId, checksum: "f".repeat(64) },
    });

    expect(found).toEqual({
      ok: true,
      value: {
        workspaceId,
        content: earlier.content,
        version: earlier.version,
        checksum: earlier.checksum,
        isDefaultTemplate: false,
      },
    });
    expect(missing).toMatchObject({ ok: false });
    expect(calls.map((call) => call.operation)).not.toContain("GET /v1/writing-policy-template");
  });

  it("opens the policy editor on the saved policy, or on the template when none is saved", async () => {
    const saved = {
      checksum: "c".repeat(64),
      version: `sha256:${"c".repeat(12)}`,
      createdAt: "2026-10-23T08:00:00.000Z",
      priorChecksum: null,
      content: "# Writing policy\n\nKeep each bullet to one sentence.",
    };
    let stored: typeof saved | undefined;
    const { port } = portOver({
      "GET /v1/workspaces/{workspaceId}/writing-policy": () => {
        if (stored === undefined) {
          throw new ApiRequestError(404, "not_found", "The workspace has no writing policy.");
        }
        return stored;
      },
      "GET /v1/writing-policy-template": () => ({ content: "# Default CV writing policy\n" }),
      "PUT /v1/workspaces/{workspaceId}/writing-policy": (input) => {
        stored = { ...saved, content: (input.body as { content: string }).content };
        return stored;
      },
    });

    const template = await port.execute({ type: "writing-policy.read", input: { workspaceId } });
    const written = await port.execute({
      type: "writing-policy.save",
      input: { workspaceId, content: saved.content },
    });
    const reread = await port.execute({ type: "writing-policy.read", input: { workspaceId } });

    expect(template).toEqual({
      ok: true,
      value: {
        workspaceId,
        content: "# Default CV writing policy\n",
        version: null,
        checksum: null,
        isDefaultTemplate: true,
      },
    });
    expect(written).toEqual({
      ok: true,
      value: { workspaceId, version: saved.version, checksum: saved.checksum },
    });
    expect(reread).toMatchObject({
      ok: true,
      value: { content: saved.content, checksum: saved.checksum, isDefaultTemplate: false },
    });
  });
});
