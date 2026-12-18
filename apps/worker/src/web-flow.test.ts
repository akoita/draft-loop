import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApi, composeHostedApplication } from "@draft-loop/api";
import {
  createApplicationService,
  createHostedApplicationDriver,
  withRunBudgetDefaults,
} from "@draft-loop/application";
import { createFilesystemBlobStorage } from "@draft-loop/storage/blobs";
import {
  grantPostgresStorageAccess,
  hostedApplicationPorts,
  hostedWorkspaceReference,
  migratePostgresStorage,
  openPostgresStorage,
} from "@draft-loop/storage-postgres";
import { createCapabilityPort } from "@draft-loop/ui/bridge";
import { createBridgeReviewPort } from "@draft-loop/ui/native";
import { workspaceSetupPresets } from "@draft-loop/ui/workspace-setup-model";
import {
  type ApiClient,
  briefEdit,
  briefPatchBody,
  consentHistory,
  consentSummary,
  createApiClient,
  createBriefBody,
  createHttpBridge,
  grantRequest,
  isGranted,
  latestRunId,
  ownerWorkspaceId,
  readDefaultApplication,
  selectionRequest,
  setupRequestBody,
  shouldPoll,
  sourceMediaType,
  startProblem,
  startRunBody,
  withdrawRequest,
  workspaceProviders,
} from "@draft-loop/web";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { injectFetch, runtimeRole, runtimeUrl, tenantKeyBlobs } from "./hosted-test-support.js";
import { createRunJobHandler } from "./run-job-handler.js";

/** The first-run screen's defaults: English, two rounds and the Balanced preset. */
function balancedFirstRun() {
  const preset = workspaceSetupPresets().find(({ id }) => id === "balanced");
  if (preset === undefined) throw new Error("The Balanced preset is listed.");
  return { language: "en", maxRounds: 2, preset };
}

/** Set by the CI `Server storage` job and by developers with a local server; skipped otherwise. */
const connectionString = process.env.DRAFT_LOOP_TEST_POSTGRES_URL;

const ownerToken = "owner-token-for-tests-0123456789abcdef";
const tenantId = "tenant-web";
const budgetCeiling = { maxRounds: 5, maxCostUsd: 3, maxDurationMs: 1_800_000 };
const career =
  "# Experience\n\n## Platform Engineer, Example Ledger (2020-2024)\n\nBuilt TypeScript services with deterministic testing.\n";

describe.runIf(connectionString !== undefined)("web screen flow on Postgres", () => {
  const url = connectionString ?? "";
  const schema = `web_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Client({ connectionString: url });
  let blobRoot: string;

  beforeAll(async () => {
    await admin.connect();
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.query(`DO $$
      BEGIN
        CREATE ROLE ${runtimeRole} LOGIN PASSWORD '${runtimeRole}';
      EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
      END $$`);
    await migratePostgresStorage({ connectionString: url, schema });
    await grantPostgresStorageAccess({ connectionString: url, schema }, runtimeRole);
    blobRoot = await mkdtemp(join(tmpdir(), "draft-loop-web-blobs-"));
  });

  afterAll(async () => {
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
    await rm(blobRoot, { recursive: true, force: true });
  });

  it("takes a run from setup to a downloaded CV through the web client, with one revision", async () => {
    const storage = await openPostgresStorage({
      connectionString: runtimeUrl(url),
      schema,
      tenantId,
    });
    const blobs = tenantKeyBlobs(blobRoot, createFilesystemBlobStorage());
    const queued: { tenantId: string; workspaceId: string; runId: string }[] = [];
    // The API and the worker share the tenant's database and blobs, as their containers do.
    const api = await buildApi({
      ownerToken,
      application: composeHostedApplication({
        storage,
        blobs,
        tenantId,
        budgetCeiling,
        enqueueRun: async (workspaceId, runId) => {
          queued.push({ tenantId, workspaceId, runId });
        },
        knowledgeLocation: (versionId) => `tenants/${tenantId}/knowledge/${versionId}`,
      }),
    });
    const ports = hostedApplicationPorts({ storage, tenantId, blobs });
    const worker = createRunJobHandler({
      serviceFor: () =>
        createApplicationService(
          createHostedApplicationDriver({
            ...ports,
            settings: withRunBudgetDefaults(ports.settings, budgetCeiling),
          }),
        ),
      workspaceRoot: (job) => hostedWorkspaceReference(job.tenantId, job.workspaceId),
      allowProviderData: false,
      budgetCeiling,
    });
    const drainQueue = async () => {
      for (let job = queued.shift(); job !== undefined; job = queued.shift()) {
        await worker(job, { requeue: async () => undefined });
      }
    };
    const client: ApiClient = createApiClient({ token: ownerToken, fetch: injectFetch(api) });
    const workspace = { workspaceId: ownerWorkspaceId };

    try {
      // First run: a visit finds no workspace and shows the setup screen; create it in demo mode,
      // with the Balanced preset, so the run calls no model.
      await expect(
        client.call("GET /v1/workspaces/{workspaceId}", { path: workspace }),
      ).rejects.toMatchObject({ status: 404, code: "not_found" });
      const created = await client.call("PUT /v1/workspaces/{workspaceId}", {
        path: workspace,
        // Autopilot off: the run pauses after round 1 so the person asks for the revision below.
        body: {
          ...setupRequestBody({ ...balancedFirstRun(), fixtureMode: true }),
          autopilot: false,
        },
      });
      expect(created).toMatchObject({ fixtureMode: true });

      // Career evidence: the storage consent before the first upload.
      const storageGrant = grantRequest("material-storage", { basis: "contract" });
      if ("problem" in storageGrant) throw new Error(storageGrant.problem);
      await client.call("POST /v1/workspaces/{workspaceId}/consents", {
        path: workspace,
        body: storageGrant.body,
      });

      // Career evidence: a base, one uploaded file, and the selection.
      const base = await client.call("POST /v1/knowledge-bases", {
        body: { displayName: "Career material" },
      });
      const contentType = sourceMediaType("career.md");
      if (contentType === undefined) throw new Error("Markdown is a source type.");
      await client.call("POST /v1/knowledge-bases/{knowledgeBaseId}/sources", {
        path: { knowledgeBaseId: base.id },
        query: { name: "career.md" },
        body: new Blob([career], { type: contentType }),
        contentType,
      });
      const { sources } = await client.call("GET /v1/knowledge-bases/{knowledgeBaseId}/sources", {
        path: { knowledgeBaseId: base.id },
      });
      expect(sources.map((source) => source.displayName)).toEqual(["career.md"]);
      const selection = selectionRequest([base.id], false);
      if ("problem" in selection) throw new Error(selection.problem);
      await client.call("PUT /v1/workspaces/{workspaceId}/knowledge-selection", {
        path: workspace,
        body: selection.body,
      });

      // Job brief: paste, edit the requirements, mark the version reviewed.
      const pasted = await client.call("POST /v1/workspaces/{workspaceId}/opportunities", {
        path: workspace,
        body: createBriefBody(
          "Platform Engineer at Example Ledger: build TypeScript services.",
          new Date(),
        ),
      });
      const briefPath = { ...workspace, briefId: pasted.brief.id };
      const edited = await client.call(
        "PATCH /v1/workspaces/{workspaceId}/opportunities/{briefId}",
        {
          path: briefPath,
          body: briefPatchBody(pasted.brief, {
            ...briefEdit(pasted.brief),
            role: "Platform Engineer",
            requirements: [
              {
                id: "typescript-services",
                text: "Build TypeScript services with deterministic testing",
                priority: "critical",
                sourceIds: [pasted.brief.sources[0]?.id ?? "job-posting"],
              },
            ],
          }),
        },
      );
      const reviewed = await client.call(
        "POST /v1/workspaces/{workspaceId}/opportunities/{briefId}/review",
        { path: briefPath, body: { expectedVersion: edited.brief.version } },
      );
      expect(startProblem(reviewed.brief)).toBeUndefined();

      // Start: the transmission consent names the workspace's providers before the first run.
      const transmissionGrant = grantRequest("provider-transmission", {
        basis: "candidate-consent",
        providers: workspaceProviders(created),
        confirmed: true,
        note: "Agreed by email.",
      });
      if ("problem" in transmissionGrant) throw new Error(transmissionGrant.problem);
      expect(transmissionGrant.body.providers).toEqual(["anthropic", "openai"]);
      await client.call("POST /v1/workspaces/{workspaceId}/consents", {
        path: workspace,
        body: transmissionGrant.body,
      });
      const consents = await client.call("GET /v1/workspaces/{workspaceId}/consents", {
        path: workspace,
      });
      expect(isGranted(consents, "material-storage")).toBe(true);
      expect(isGranted(consents, "provider-transmission")).toBe(true);
      expect(consentSummary(consents, "provider-transmission")).toContain("Anthropic and OpenAI");

      // Run: start, let the worker draft, and stop polling at review.
      const begun = await client.call("POST /v1/workspaces/{workspaceId}/runs", {
        path: workspace,
        header: { "idempotency-key": randomUUID() },
        body: startRunBody(reviewed.brief),
      });
      expect(shouldPoll(begun)).toBe(true);
      await drainQueue();
      // The default application lists the run, so a browser that remembers nothing finds it.
      const application = await readDefaultApplication(client);
      expect(application === undefined ? undefined : latestRunId(application)).toBe(begun.runId);
      const runPath = { ...workspace, runId: begun.runId };
      const drafted = await client.call("GET /v1/workspaces/{workspaceId}/runs/{runId}", {
        path: runPath,
      });
      expect(drafted.state).toBe("awaiting-approval");
      expect(shouldPoll(drafted)).toBe(false);

      // The shared review screen: the draft with its evidence, then one revision round, each
      // action through the port the screens dispatch on.
      const downloads: { bytes: Blob; fileName: string }[] = [];
      const screens = createBridgeReviewPort(
        createCapabilityPort(
          createHttpBridge({
            client,
            download: (bytes, fileName) => downloads.push({ bytes, fileName }),
          }),
        ),
      );
      expect(screens.exportsDownload).toBe(true);
      // Opened from the home's application list, as the screens open it.
      if (application === undefined) throw new Error("The default application is listed.");
      screens.selectApplication?.(application.id);
      let shared = await screens.load();
      expect(shared).toMatchObject({
        workspaceId: ownerWorkspaceId,
        runId: begun.runId,
        state: "awaiting-approval",
      });
      expect(shared.artifact.sections.length).toBeGreaterThan(0);
      shared = await screens.dispatch(shared, {
        type: "request-revision",
        candidateDirection: "Lead with the TypeScript services.",
      });
      expect(shared.runId).toBe(begun.runId);
      await drainQueue();
      shared = await screens.load();
      expect(shared).toMatchObject({ state: "awaiting-approval", round: drafted.round + 1 });
      // The run details read what the run recorded: its models in the run list, and what the
      // author was sent.
      expect(shared.applicationRuns).toEqual([
        expect.objectContaining({ runId: begun.runId, authorModel: expect.stringMatching(/\S/) }),
      ]);
      expect(shared.applicationRuns?.[0]?.criticModel).toMatch(/\S/);
      expect(shared.authorInput).not.toBeNull();

      // Decide every finding: a blocking one is overridden with a reason, the rest accepted.
      for (const finding of shared.findings) {
        shared = await screens.dispatch(
          shared,
          finding.severity === "error"
            ? {
                type: "finding-decision",
                findingId: finding.id,
                decision: "overridden",
                rationale: "Checked against the source.",
              }
            : { type: "finding-decision", findingId: finding.id, decision: "accepted" },
        );
      }
      expect(shared.findings.map(({ decision }) => decision)).toEqual(
        shared.findings.map(({ severity }) => (severity === "error" ? "overridden" : "accepted")),
      );
      // The server keeps the decisions: the run's own review reads them back.
      const review = await client.call("GET /v1/workspaces/{workspaceId}/runs/{runId}/review", {
        path: runPath,
      });
      expect(review.findings.map(({ decision }) => decision)).toEqual(
        shared.findings.map(({ decision }) => decision),
      );

      // Approve on the shared screen, past any failing final check with a reason.
      shared = await screens.dispatch(shared, { type: "approve" });
      if (shared.state !== "approved") {
        shared = await screens.dispatch(shared, {
          type: "approve",
          readinessOverrideRationale: "Synthetic test run: the owner accepts the open checks.",
        });
      }
      expect(shared).toMatchObject({ state: "approved", runId: begun.runId });

      // Export on the shared screen: Modern by default, downloaded by the browser under the
      // name the screen then shows.
      shared = await screens.dispatch(shared, { type: "export", format: "docx" });
      const download = downloads.at(-1);
      if (download === undefined) throw new Error("The export was downloaded.");
      const { exports } = await client.call(
        "GET /v1/workspaces/{workspaceId}/runs/{runId}/exports",
        { path: runPath },
      );
      const [exported] = exports;
      if (exported === undefined) throw new Error("The run has an export.");
      expect(exported).toMatchObject({ format: "docx", templateId: "modern" });
      expect(download.fileName).toBe(exported.fileName);
      expect(download.fileName).toMatch(/-CV-\d{4}-\d{2}-\d{2}\.docx$/u);
      expect(shared).toMatchObject({ state: "exported", exportPath: download.fileName });
      const bytes = Buffer.from(await download.bytes.arrayBuffer());
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(exported.checksum);
      expect(bytes.byteLength).toBe(exported.sizeBytes);
      // A DOCX is a zip archive.
      expect(bytes.subarray(0, 2).toString("latin1")).toBe("PK");

      // The member withdraws the transmission consent; the history keeps both entries.
      const withdrawal = withdrawRequest("provider-transmission", consents);
      if ("problem" in withdrawal) throw new Error(withdrawal.problem);
      await client.call("POST /v1/workspaces/{workspaceId}/consents", {
        path: workspace,
        body: withdrawal.body,
      });
      const after = await client.call("GET /v1/workspaces/{workspaceId}/consents", {
        path: workspace,
      });
      expect(isGranted(after, "provider-transmission")).toBe(false);
      expect(isGranted(after, "material-storage")).toBe(true);
      expect(consentHistory(after, "provider-transmission").map((entry) => entry.action)).toEqual([
        "withdrawn",
        "granted",
      ]);
    } finally {
      await api.close();
      await storage.close();
    }
  }, 120_000);
});
