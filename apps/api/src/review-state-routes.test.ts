import type {
  ApplicationService,
  ApplicationView,
  HostedKnowledgeIntake,
  RunExport,
  RunReview,
  WorkspaceDescriptor,
} from "@draft-loop/application";
import type { PreferenceSuggestions } from "@draft-loop/application/preference-suggestions";
import { type RunSnapshot, reviewFindingId } from "@draft-loop/orchestrator";
import {
  createMemoryFactSuggestionStore,
  type FactSuggestionStore,
} from "@draft-loop/storage/fact-suggestions";
import { fixtureFactSuggestion } from "@draft-loop/storage/fact-suggestions-conformance";
import { createCapabilityPort } from "@draft-loop/ui/bridge";
import Fastify, { type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildApi } from "./app.js";
import { registerReviewStateRoutes } from "./review-state-routes.js";

const ownerToken = "owner-token-for-tests-0123456789abcdef";
const authorization = `Bearer ${ownerToken}`;
const at = "2026-10-25T00:00:00.000Z";
const root = "/tenants/owner/workspaces/workspace-1";
const url = "/v1/workspaces/workspace-1/review-state";
const jobText =
  "Platform Engineer at Example Ledger\n\nRequirements:\n- Build TypeScript services\n- Write deterministic tests\n";

const descriptor = {
  // The driver's own id differs from the one in the path, as on the hosted service.
  id: "workspace-0b5c",
  root,
  language: "en",
  requiredSections: ["summary", "experience"],
  maxRounds: 3,
  maxCostUsd: 3,
  author: { company: "anthropic", model: "claude-sonnet-5-5" },
  critic: { company: "openai", model: "gpt-6.1-sol" },
  fixtureMode: true,
  candidateKnowledgeSelection: [{ storeId: "store-1", knowledgeBaseId: "kb-1" }],
} as unknown as WorkspaceDescriptor;

const application = {
  schemaVersion: 1,
  id: "app-ledger",
  name: "Example Ledger platform engineer",
  jobSource: { kind: "stored-text", text: jobText },
  createdAt: at,
  updatedAt: at,
  status: "drafting",
  isDefault: false,
  briefs: [{ briefId: "brief-1", latestVersion: 2, status: "reviewed", createdAt: at }],
  runs: [],
  exports: [],
  archivedAt: null,
  nameChosen: true,
  suggestedName: null,
  modelProfiles: null,
  chosenRun: null,
} as unknown as ApplicationView;

/** A fictional candidate's draft, awaiting approval after one round. */
const artifact = {
  id: "artifact-1",
  version: 1,
  createdAt: at,
  sections: [
    {
      id: "experience",
      title: "Experience",
      kind: "experience",
      blocks: [
        {
          id: "block-1",
          type: "bullet",
          text: "Built TypeScript services for Example Ledger.",
          claimIds: ["claim-1"],
        },
      ],
    },
  ],
  claims: [
    {
      id: "claim-1",
      text: "Built TypeScript services for Example Ledger.",
      status: "supported",
      substantive: true,
      evidence: [{ sourcePath: "career.md", excerpt: "Built TypeScript services." }],
    },
  ],
  decisions: [],
};

const snapshot = {
  schemaVersion: 1,
  runId: "run-1",
  workspaceId: "workspace-1",
  contextSnapshotId: "context-1",
  state: "awaiting-approval",
  round: 1,
  currentStep: null,
  artifact,
  approvedArtifact: null,
  findings: [
    {
      code: "unsupported-claim",
      category: "grounding",
      severity: "warning",
      message: "The claim needs a dated source.",
      claimId: "claim-1",
      requirementId: "typescript-services",
    },
  ],
  latestEvaluation: null,
  readinessDecision: null,
  totalCostUsd: 0,
  budget: { maxRounds: 3, maxCostUsd: 3, maxDurationMs: 1_800_000 },
  executionHistory: [],
  approval: "pending",
  startedAt: at,
  updatedAt: at,
  lastError: null,
} as unknown as RunSnapshot;

const findingId = reviewFindingId(snapshot, artifact, 0, "unsupported-claim");

const review = {
  snapshot,
  draft: {
    ...artifact,
    sections: [
      {
        ...artifact.sections[0],
        blocks: [
          {
            id: "block-1",
            type: "bullet",
            text: "Built and tested TypeScript services for Example Ledger.",
            edited: true,
            claimIds: ["claim-1"],
          },
        ],
      },
    ],
  },
  findings: [
    {
      id: findingId,
      code: "unsupported-claim",
      category: "grounding",
      severity: "warning",
      message: "The claim needs a dated source.",
      decision: "accepted",
      rationale: "Added the date by hand.",
    },
  ],
  independentReview: {
    authorLineage: "anthropic",
    criticLineage: "openai",
    lineagesDistinct: true,
    required: true,
  },
  readiness: null,
  approvalCheck: null,
  candidateDirection: null,
} as unknown as RunReview;

/** Only the methods a test scripts exist; calling any other one fails the test. */
function scriptedService(methods: Partial<ApplicationService>): ApplicationService {
  return new Proxy(methods, {
    get: (target, name) =>
      (target as Record<string | symbol, unknown>)[name] ??
      (() => {
        throw new Error(`unexpected service call: ${String(name)}`);
      }),
  }) as ApplicationService;
}

/** One knowledge base holding two sources of a fictional candidate's career. */
const knowledgeIntake = {
  listSources: vi.fn(async () => [{}, {}]),
} as unknown as HostedKnowledgeIntake;

const baseMethods: Partial<ApplicationService> = {
  readWorkspace: async () => descriptor,
  getWritingPolicy: async () => undefined,
  listWritingPolicyVersions: async () => [],
  listApplications: async () => [application],
  listRunExports: async () => [],
  readRunEvidenceMode: async () => undefined,
  readRunAuthorInput: async () => undefined,
  readRunModels: async () => undefined,
  readRunListRows: async () => undefined,
  readRunWritingPolicy: async () => undefined,
  readRunCvSelection: async () => undefined,
};

/** What the shared screens make of a response: the port validates every field it reads. */
async function throughPort(body: unknown) {
  const port = createCapabilityPort({
    capabilities: ["review.load"],
    invoke: async () => ({ ok: true, value: body }),
  });
  return port.execute({ type: "review.load", input: {} });
}

let app: FastifyInstance;

async function build(
  methods: Partial<ApplicationService>,
  preferenceSuggestions?: PreferenceSuggestions,
  factSuggestions?: FactSuggestionStore,
): Promise<void> {
  app = await buildApi({
    ownerToken,
    application: {
      service: scriptedService({ ...baseMethods, ...methods }),
      workspaceRoot: (workspaceId) => `/tenants/owner/workspaces/${workspaceId}`,
      enqueueRun: async () => undefined,
      budgetCeiling: { maxRounds: 5, maxCostUsd: 3, maxDurationMs: 1_800_000 },
      monthUsage: async () => [],
      knowledgeIntake,
      ...(preferenceSuggestions === undefined ? {} : { preferenceSuggestions }),
      ...(factSuggestions === undefined ? {} : { factSuggestions }),
    },
  });
}

afterEach(async () => {
  await app.close();
});

describe("review state", () => {
  it("marks the policy version an accepted suggestion saved with its run count (#2670)", async () => {
    const policy = (char: string, createdAt: string, priorChecksum: string | null) => ({
      checksum: char.repeat(64),
      version: `sha256:${char.repeat(12)}`,
      schemaVersion: 1,
      createdAt,
      priorChecksum,
    });
    const written = policy("a", "2026-11-01T08:00:00.000Z", null);
    const suggested = policy("b", "2026-11-02T08:00:00.000Z", written.checksum);
    const sources = vi.fn(async () => [
      {
        suggestionId: "preference-0123456789abcdef",
        policyChecksum: suggested.checksum,
        runIds: ["run-a", "run-b", "run-c"],
        acceptedAt: "2026-11-02T08:00:00.000Z",
      },
    ]);
    await build(
      {
        getApplication: async () => application,
        getWritingPolicy: async () => suggested as never,
        listWritingPolicyVersions: async () => [written, suggested] as never,
      },
      { sources } as unknown as PreferenceSuggestions,
    );

    const response = await app.inject({
      method: "GET",
      url: `${url}?applicationId=app-ledger`,
      headers: { authorization },
    });

    expect(response.statusCode).toBe(200);
    expect(sources).toHaveBeenCalledWith(root);
    const history = response.json().setup.writingPolicyHistory;
    expect(history).toEqual([written, { ...suggested, suggestedFromRunCount: 3 }]);
    // Only the count leaves the server, and the shared screens accept it.
    expect(JSON.stringify(response.json())).not.toContain("run-a");
    expect(await throughPort(response.json())).toMatchObject({ ok: true });
  });

  it("opens an application without a run on its start state, ready from its job and sources", async () => {
    const getApplication = vi.fn(async () => application);
    await build({ getApplication });

    const response = await app.inject({
      method: "GET",
      url: `${url}?applicationId=app-ledger`,
      headers: { authorization },
    });

    expect(response.statusCode).toBe(200);
    expect(getApplication).toHaveBeenCalledWith({ root, applicationId: "app-ledger" });
    const state = response.json();
    expect(state).toMatchObject({
      workspaceId: "workspace-1",
      workspaceName: "workspace-1",
      runId: "pending",
      state: "collecting",
      setup: {
        fixtureMode: true,
        jobDescriptionReady: true,
        evidenceSourceCount: 2,
        writingPolicyStatus: "none",
        reviewedOpportunity: { briefId: "brief-1", version: 2 },
        ready: true,
        nextSteps: [],
      },
      providerTransmissionPreflight: {
        required: false,
        acknowledged: true,
        author: { company: "anthropic", endpoint: "scripted fixture (no provider call)" },
      },
    });
    // The tenant's reference for the workspace never reaches the screen.
    expect(response.body).not.toContain("/tenants/");
    await expect(throughPort(state)).resolves.toMatchObject({
      ok: true,
      value: { runId: "pending" },
    });
  });

  it("names what is missing before a workspace without a job or sources can start", async () => {
    const empty = { ...application, jobSource: { kind: "local-file", path: "job.md" }, briefs: [] };
    await build({
      readWorkspace: async () => ({ ...descriptor, candidateKnowledgeSelection: [] }),
      listApplications: async () => [empty as unknown as ApplicationView],
      status: async () => undefined,
    });

    const response = await app.inject({ method: "GET", url, headers: { authorization } });

    expect(response.statusCode).toBe(200);
    expect(response.json().setup).toMatchObject({
      ready: false,
      nextSteps: [
        "Add a target job description.",
        "Add at least one source to the selected knowledge base.",
      ],
    });
  });

  it("asks for reviewed requirements before a job with no reviewed brief can start (#2813)", async () => {
    for (const briefs of [
      [],
      [{ briefId: "brief-1", latestVersion: 1, status: "draft", createdAt: at }],
    ]) {
      const unreviewed = { ...application, briefs } as unknown as ApplicationView;
      await build({ getApplication: async () => unreviewed });

      const response = await app.inject({
        method: "GET",
        url: `${url}?applicationId=app-ledger`,
        headers: { authorization },
      });

      expect(response.statusCode).toBe(200);
      const step = "Extract and review this application's requirements before starting.";
      expect(response.json().setup).toMatchObject({
        jobDescriptionReady: true,
        reviewedOpportunity: null,
        jobRequirementProblem: step,
        ready: false,
        nextSteps: [step],
      });
      await app.close();
    }
    await build({});
  });

  it("shows an application's newest run with the person's decisions and edits", async () => {
    const withRun = {
      ...application,
      runs: [{ id: "run-1", state: "awaiting-approval", startedAt: at, updatedAt: at }],
    };
    const status = vi.fn(async () => snapshot);
    const readRunReview = vi.fn(async () => review);
    await build({
      getApplication: async () => withRun as unknown as ApplicationView,
      status,
      readRunReview,
      readRunRequirements: async () => [
        { id: "typescript-services", text: "Build TypeScript services" },
      ],
    });

    const response = await app.inject({
      method: "GET",
      url: `${url}?applicationId=app-ledger`,
      headers: { authorization },
    });

    expect(response.statusCode).toBe(200);
    expect(status).toHaveBeenCalledWith({ root, runId: "run-1" });
    const state = response.json();
    expect(state).toMatchObject({
      runId: "run-1",
      state: "awaiting-approval",
      execution: { status: "idle" },
      artifact: {
        sections: [
          { blocks: [{ text: "Built and tested TypeScript services for Example Ledger." }] },
        ],
      },
      findings: [
        {
          id: findingId,
          decision: "accepted",
          rationale: "Added the date by hand.",
          requirement: { id: "typescript-services", text: "Build TypeScript services" },
        },
      ],
      providerExposure: { independentReview: { lineagesDistinct: true } },
    });
    await expect(throughPort(state)).resolves.toMatchObject({
      ok: true,
      value: { runId: "run-1" },
    });
  });

  it("lists the application's runs with their models, and the run's recorded evidence mode", async () => {
    const withRuns = {
      ...application,
      runs: [
        { id: "run-1", state: "awaiting-approval", startedAt: at, updatedAt: at },
        {
          id: "run-0",
          state: "stopped",
          startedAt: "2026-10-21T10:00:00.000Z",
          updatedAt: "2026-10-21T10:00:00.000Z",
        },
      ],
      chosenRun: { runId: "run-0" },
    };
    await build({
      getApplication: async () => withRuns as unknown as ApplicationView,
      status: async ({ runId }) =>
        runId === "run-0"
          ? { ...snapshot, runId: "run-0", state: "stopped", startedAt: "2026-10-21T10:00:00.000Z" }
          : snapshot,
      readRunReview: async () => review,
      readRunRequirements: async () => [],
      readRunModels: async () => ({
        author: { company: "anthropic", modelId: "synthetic-author", effort: "high" },
        critic: { company: "openai", modelId: "synthetic-critic" },
      }),
      readRunEvidenceMode: async () => ({
        requestedMode: "full-source",
        effectiveMode: "retrieval",
        chunkCount: 12,
        sourceCount: 2,
        fallbackReason: "budget-exceeded",
      }),
    });

    const response = await app.inject({
      method: "GET",
      url: `${url}?applicationId=app-ledger`,
      headers: { authorization },
    });

    expect(response.statusCode).toBe(200);
    const state = response.json();
    expect(state.applicationRuns).toEqual([
      expect.objectContaining({
        runId: "run-1",
        authorModel: "synthetic-author",
        criticModel: "synthetic-critic",
        authorEffort: "high",
        latest: true,
      }),
      expect.objectContaining({ runId: "run-0", state: "stopped", latest: false, chosen: true }),
    ]);
    expect(state.evidenceMode).toMatchObject({
      effectiveMode: "retrieval",
      fallbackReason: "budget-exceeded",
    });
    await expect(throughPort(state)).resolves.toMatchObject({ ok: true });
  });

  it("shows the writing policy the run used, as metadata only (#1968)", async () => {
    const effective = {
      checksum: "c".repeat(64),
      version: "policy-3",
      schemaVersion: 1,
      createdAt: at,
      priorChecksum: null,
    };
    await build({
      status: async () => snapshot,
      readRunReview: async () => review,
      readRunRequirements: async () => [],
      readRunWritingPolicy: async () => ({
        effective: { ...effective, policy: { rules: ["never shown"] } },
        lineage: { kind: "workspace" },
        base: effective,
      }),
    } as Partial<ApplicationService>);

    const response = await app.inject({ method: "GET", url, headers: { authorization } });

    expect(response.statusCode).toBe(200);
    const state = response.json();
    expect(state.writingPolicy).toEqual({
      effective,
      lineage: { kind: "workspace" },
      base: effective,
    });
    expect(response.body).not.toContain("never shown");
    await expect(throughPort(state)).resolves.toMatchObject({ ok: true });
  });

  it("shows the run's CV selection with requirement texts (#3546)", async () => {
    await build({
      status: async () => snapshot,
      readRunReview: async () => review,
      readRunRequirements: async () => [{ id: "r1", text: "Fictional requirement" }],
      readRunCvSelection: async () => ({
        status: "selected" as const,
        items: [
          {
            entryId: "e1",
            tier: "must-include" as const,
            action: "Did fictional work",
            role: "Engineer",
            supports: ["r1"],
            partlySupports: [],
            reason: "Supports a critical or high requirement.",
          },
        ],
        unansweredRequirementIds: [],
      }),
    } as Partial<ApplicationService>);

    const response = await app.inject({ method: "GET", url, headers: { authorization } });

    expect(response.statusCode).toBe(200);
    const state = response.json();
    expect(state.cvSelection).toEqual({
      status: "selected",
      items: [expect.objectContaining({ supports: ["Fictional requirement"] })],
      unanswered: [],
    });
    await expect(throughPort(state)).resolves.toMatchObject({ ok: true });
  });

  it("counts the profile suggestions an approved run's edits filed (#3168)", async () => {
    const store = createMemoryFactSuggestionStore();
    const filed = (id: string, runId: string, value: string) => ({
      ...fixtureFactSuggestion(id, value),
      origin: { kind: "review-edit" as const, runId, blockId: "block-1" },
    });
    await store.insert("workspace-1", filed("fsg_fixture0001", "run-1", "Led a team of 8"));
    await store.insert("workspace-1", filed("fsg_fixture0002", "run-other", "Led a team of 9"));
    await build(
      {
        status: async () => ({ ...snapshot, state: "approved", approval: "approved" }),
        readRunReview: async () => review,
        readRunRequirements: async () => [],
      },
      undefined,
      store,
    );

    const response = await app.inject({ method: "GET", url, headers: { authorization } });

    expect(response.statusCode).toBe(200);
    expect(response.json().profileSuggestions).toEqual({ pending: 1 });
    expect(JSON.stringify(response.json())).not.toContain("team of 8");
    expect(await throughPort(response.json())).toMatchObject({ ok: true });
  });

  it("names an exported run's newest download instead of a path on this machine", async () => {
    const exported = (id: string, createdAt: string) =>
      ({ id, runId: "run-1", format: "docx", createdAt }) as unknown as RunExport;
    const listRunExports = vi.fn(async () => [
      exported("export-old", "2026-10-24T09:00:00.000Z"),
      exported("export-new", "2026-10-25T09:00:00.000Z"),
    ]);
    await build({
      status: async () => ({ ...snapshot, state: "exported", approval: "approved" }),
      readRunReview: async () => review,
      readRunRequirements: async () => [],
      listRunExports,
    });

    const response = await app.inject({ method: "GET", url, headers: { authorization } });

    expect(response.statusCode).toBe(200);
    expect(listRunExports).toHaveBeenCalledWith({ root, runId: "run-1" });
    expect(response.json()).toMatchObject({
      state: "exported",
      exportPath: "cv-2026-10-25-export-new.docx",
    });
  });

  it("refuses a run that is not the application's, and an unknown application", async () => {
    await build({
      getApplication: async ({ applicationId }) =>
        applicationId === "app-ledger" ? application : undefined,
    });

    const foreignRun = await app.inject({
      method: "GET",
      url: `${url}?applicationId=app-ledger&runId=run-elsewhere`,
      headers: { authorization },
    });
    const unknown = await app.inject({
      method: "GET",
      url: `${url}?applicationId=app-missing`,
      headers: { authorization },
    });

    expect(foreignRun.statusCode).toBe(404);
    expect(foreignRun.json()).toMatchObject({ error: { code: "not_found" } });
    expect(unknown.statusCode).toBe(404);
  });

  it.each([
    ["the worker retries", { code: "invalid-response", retryable: true, attempt: 1 }, true],
    ["no retry is left", { code: "invalid-response", retryable: false, attempt: 3 }, false],
    ["the credit ran out", { code: "quota-exhausted", retryable: false, attempt: 1 }, false],
  ])(
    "never offers a hand retry of a failed step, and says when %s",
    async (_label, error, automaticRetry) => {
      const failed = {
        ...snapshot,
        state: "provider-error",
        currentStep: "author",
        lastError: {
          ...error,
          message: "provider text that may quote the prompt",
          provider: "anthropic",
          modelId: "claude-test-author",
          step: "author",
          maxAttempts: 3,
          providerRequestId: null,
        },
      } as unknown as RunSnapshot;
      await build({
        status: async () => failed,
        readRunReview: async () => review,
        readRunRequirements: async () => [],
      });

      const response = await app.inject({
        method: "GET",
        url: `${url}?runId=run-1`,
        headers: { authorization },
      });

      expect(response.statusCode, response.body).toBe(200);
      const state = response.json();
      expect(state.providerFailure).toMatchObject({
        retryAvailable: false,
        automaticRetry,
        availableActions: ["stop"],
      });
      await expect(throughPort(state)).resolves.toMatchObject({ ok: true });
    },
  );

  it("asks only a self-hosted server's owner to add credit to the provider account", async () => {
    const failed = {
      ...snapshot,
      state: "provider-error",
      currentStep: "author",
      artifact: null,
      lastError: {
        code: "quota-exhausted",
        retryable: false,
        attempt: 1,
        message: "provider text",
        provider: "openai",
        modelId: "critic-test",
        step: "author",
        maxAttempts: 3,
        providerRequestId: null,
      },
    } as unknown as RunSnapshot;
    const failure = async (hosted: boolean) => {
      app = Fastify();
      app.setValidatorCompiler(validatorCompiler);
      app.setSerializerCompiler(serializerCompiler);
      registerReviewStateRoutes(app, {
        service: scriptedService({
          ...baseMethods,
          status: async () => failed,
          readRunReview: async () => review,
          readRunRequirements: async () => [],
        }),
        workspaceRoot: (workspaceId) => `/tenants/owner/workspaces/${workspaceId}`,
        ...(hosted ? { extraRounds: { offer: async () => null } } : {}),
      });
      const response = await app.inject({ method: "GET", url: `${url}?runId=run-1` });
      expect(response.statusCode, response.body).toBe(200);
      await expect(throughPort(response.json())).resolves.toMatchObject({ ok: true });
      await app.close();
      return response.json().providerFailure;
    };

    const hosted = await failure(true);
    expect(hosted).toMatchObject({ code: "quota-exhausted", serviceCredit: "returned" });
    expect(hosted.explanation).toContain("nothing for you to fix");
    expect(hosted.explanation).not.toContain("Add credits");
    const selfHosted = await failure(false);
    expect(selfHosted.explanation).toContain("Add credits");
    expect(selfHosted).not.toHaveProperty("serviceCredit");
  });

  it("names when the worker's retry starts, counted from the failure", async () => {
    const failedAt = "2026-10-25T10:00:00.000Z";
    const failed = (code: string, retryNotBefore?: string) =>
      ({
        ...snapshot,
        state: "provider-error",
        currentStep: "critic",
        updatedAt: failedAt,
        lastError: {
          code,
          retryable: true,
          attempt: 1,
          message: "provider text",
          provider: "openai",
          modelId: "critic-test",
          step: "critic",
          maxAttempts: 3,
          providerRequestId: null,
          ...(retryNotBefore === undefined ? {} : { retryNotBefore }),
        },
      }) as unknown as RunSnapshot;
    const retryTime = async (run: RunSnapshot) => {
      await build({
        status: async () => run,
        readRunReview: async () => review,
        readRunRequirements: async () => [],
      });
      const response = await app.inject({
        method: "GET",
        url: `${url}?runId=run-1`,
        headers: { authorization },
      });
      await app.close();
      return response.json().providerFailure.retryNotBefore;
    };

    expect(await retryTime(failed("invalid-response"))).toBe("2026-10-25T10:00:10.000Z");
    expect(await retryTime(failed("rate-limit", "2026-10-25T10:00:05.000Z"))).toBe(
      "2026-10-25T10:01:00.000Z",
    );
    expect(await retryTime(failed("timeout", "2026-10-25T10:00:30.000Z"))).toBe(
      "2026-10-25T10:00:30.000Z",
    );
  });

  it("refuses an unknown run named without an application", async () => {
    await build({ status: async () => undefined });

    const response = await app.inject({
      method: "GET",
      url: `${url}?runId=run-missing`,
      headers: { authorization },
    });

    expect(response.statusCode).toBe(404);
  });
});
