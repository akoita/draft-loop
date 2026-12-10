import { type ApplicationService, RunActionError, type RunReview } from "@draft-loop/application";
import { type RunSnapshot, RunTransitionError } from "@draft-loop/orchestrator";
import {
  type AgentTokenScope,
  type AgentTokenStore,
  createMemoryAgentTokenStore,
} from "@draft-loop/storage/agent-tokens";
import {
  createMemoryFactSuggestionStore,
  type FactSuggestionStore,
} from "@draft-loop/storage/fact-suggestions";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

import { agentTokenHash, newAgentToken } from "./agent-token-auth.js";
import { buildApi } from "./app.js";

const ownerToken = "owner-token-for-tests-0123456789abcdef";
const authorization = `Bearer ${ownerToken}`;
const at = "2026-10-22T10:00:00.000Z";
const root = "/tenants/owner/workspaces/workspace-1";

const snapshot = {
  schemaVersion: 1,
  runId: "run-1",
  workspaceId: "workspace-1",
  contextSnapshotId: "context-1",
  state: "awaiting-approval",
  round: 1,
  currentStep: null,
  artifact: { id: "artifact-1" },
  findings: [{ code: "unsupported-claim" }],
  totalCostUsd: 0,
  executionHistory: [],
  approval: "pending",
  startedAt: at,
  updatedAt: at,
  lastError: null,
} as unknown as RunSnapshot;

/** A synthetic review of a fictional candidate's draft. */
const syntheticReview: RunReview = {
  snapshot,
  draft: {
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
            edited: false,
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
  },
  findings: [
    {
      id: "run-1:finding:0123456789abcdef:0:unsupported-claim",
      code: "unsupported-claim",
      category: "grounding",
      severity: "warning",
      message: "The claim needs a dated source.",
      decision: "pending",
      claimId: "claim-1",
      requirement: { id: "typescript-services", text: "Build TypeScript services" },
    },
  ],
  independentReview: {
    authorLineage: "anthropic",
    criticLineage: "openai",
    lineagesDistinct: true,
    required: true,
  },
  readiness: {
    status: "awaiting-approval",
    ready: true,
    stopReason: "ready",
    scores: [{ dimension: "grounding", score: 0.9, threshold: 0.8, meets: true }],
  },
  approvalCheck: null,
  candidateDirection: null,
};

let app: FastifyInstance;
let logs: string[] = [];

async function build(
  service: Partial<ApplicationService>,
  enqueueRun: (workspaceId: string, runId: string) => Promise<void> = async () => undefined,
  factSuggestions?: FactSuggestionStore,
  agentTokens?: AgentTokenStore,
): Promise<void> {
  logs = [];
  app = await buildApi({
    ownerToken,
    ...(agentTokens === undefined ? {} : { agentTokens }),
    logger: { level: "info", stream: { write: (line: string) => logs.push(line) } },
    application: {
      service: service as ApplicationService,
      workspaceRoot: (workspaceId) => `/tenants/owner/workspaces/${workspaceId}`,
      enqueueRun,
      budgetCeiling: { maxRounds: 5, maxCostUsd: 3, maxDurationMs: 1_800_000 },
      monthUsage: async () => [],
      ...(factSuggestions === undefined ? {} : { factSuggestions }),
    },
  });
}

afterEach(async () => {
  await app.close();
});

describe("run review", () => {
  it("reads the draft, its findings with their decisions, and the recorded readiness", async () => {
    const readRunReview = vi.fn(async () => syntheticReview);
    await build({ readRunReview });

    const response = await app.inject({
      method: "GET",
      url: "/v1/workspaces/workspace-1/runs/run-1/review",
      headers: { authorization },
    });

    expect(response.statusCode).toBe(200);
    expect(readRunReview).toHaveBeenCalledWith({ root, runId: "run-1" });
    const body = response.json();
    expect(body.run).toMatchObject({ runId: "run-1", state: "awaiting-approval", findingCount: 1 });
    expect(body.draft.sections[0].blocks[0]).toEqual(syntheticReview.draft?.sections[0]?.blocks[0]);
    expect(body.draft.claims[0].evidence).toEqual([
      { sourcePath: "career.md", excerpt: "Built TypeScript services." },
    ]);
    expect(body.findings).toEqual(syntheticReview.findings);
    expect(body.independentReview.lineagesDistinct).toBe(true);
    expect(body.readiness.scores).toHaveLength(1);
    expect(body.approvalCheck).toBeNull();
    expect(body).not.toHaveProperty("snapshot");
  });

  it("answers a run with no draft yet with a null draft", async () => {
    await build({
      readRunReview: async () => ({
        ...syntheticReview,
        snapshot: { ...snapshot, state: "drafting", artifact: null, findings: [] },
        draft: null,
        findings: [],
        readiness: null,
      }),
    });

    const response = await app.inject({
      method: "GET",
      url: "/v1/workspaces/workspace-1/runs/run-1/review",
      headers: { authorization },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ draft: null, findings: [], readiness: null });
  });

  it("answers 404 for an unknown run", async () => {
    await build({ readRunReview: async () => undefined });

    const response = await app.inject({
      method: "GET",
      url: "/v1/workspaces/workspace-1/runs/missing/review",
      headers: { authorization },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe("not_found");
  });

  it("needs the owner token", async () => {
    await build({ readRunReview: async () => syntheticReview });

    const response = await app.inject({
      method: "GET",
      url: "/v1/workspaces/workspace-1/runs/run-1/review",
    });

    expect(response.statusCode).toBe(401);
  });
});

/** An agent token for workspace-1 with these scopes, stored in a fresh store. */
async function agentWith(scopes: readonly AgentTokenScope[]) {
  const store = createMemoryAgentTokenStore();
  const issued = newAgentToken();
  await store.insert({
    id: issued.id,
    workspaceId: "workspace-1",
    label: "Assistant",
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    scopes,
    secretHash: agentTokenHash(issued.token),
  });
  return { store, id: issued.id, headers: { authorization: `Bearer ${issued.token}` } };
}

describe("review decisions by an agent (#3410)", () => {
  const findingId = "run-1:finding:0123456789abcdef:0:unsupported-claim";
  const decisionUrl = `/v1/workspaces/workspace-1/runs/run-1/findings/${encodeURIComponent(findingId)}/decision`;

  it("records the decision as the agent's, with the candidate's reason", async () => {
    const agent = await agentWith(["review:decide"]);
    const recordReviewDecision = vi.fn(async () => undefined);
    await build(
      { recordReviewDecision, readRunReview: async () => syntheticReview },
      undefined,
      undefined,
      agent.store,
    );

    const response = await app.inject({
      method: "PUT",
      url: decisionUrl,
      headers: agent.headers,
      payload: { decision: "overridden", rationale: "No team of that size; known gap." },
    });

    expect(response.statusCode).toBe(200);
    expect(recordReviewDecision).toHaveBeenCalledWith(
      expect.objectContaining({ decision: "overridden", actor: `agent:${agent.id}` }),
    );
  });

  it("refuses a rejection without the candidate's reason", async () => {
    const decider = await agentWith(["review:decide"]);
    const recordReviewDecision = vi.fn(async () => undefined);
    await build(
      { recordReviewDecision, readRunReview: async () => syntheticReview },
      undefined,
      undefined,
      decider.store,
    );

    const unreasoned = await app.inject({
      method: "PUT",
      url: decisionUrl,
      headers: decider.headers,
      payload: { decision: "rejected" },
    });
    expect(unreasoned.statusCode).toBe(403);
    expect(unreasoned.json().error.message).toContain("reason");
    expect(recordReviewDecision).not.toHaveBeenCalled();
  });

  it("never lets an agent approve", async () => {
    const agent = await agentWith(["review:read", "review:decide"]);
    const approveRun = vi.fn();
    await build(
      { approveRun, readRunReview: async () => syntheticReview } as Partial<ApplicationService>,
      undefined,
      undefined,
      agent.store,
    );

    const response = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/approve",
      headers: agent.headers,
      payload: {},
    });
    expect(response.statusCode).toBe(403);
    expect(approveRun).not.toHaveBeenCalled();
  });
});

describe("review decisions", () => {
  const findingId = "run-1:finding:0123456789abcdef:0:unsupported-claim";

  it("records a finding decision with its rationale and answers the updated review", async () => {
    const recordReviewDecision = vi.fn(async () => undefined);
    await build({ recordReviewDecision, readRunReview: async () => syntheticReview });

    const response = await app.inject({
      method: "PUT",
      url: `/v1/workspaces/workspace-1/runs/run-1/findings/${encodeURIComponent(findingId)}/decision`,
      headers: { authorization },
      payload: { decision: "rejected", rationale: "The source dates it." },
    });

    expect(response.statusCode).toBe(200);
    expect(recordReviewDecision).toHaveBeenCalledWith({
      root,
      runId: "run-1",
      kind: "finding",
      targetId: findingId,
      decision: "rejected",
      rationale: "The source dates it.",
    });
    expect(response.json().run.runId).toBe("run-1");
    const decided = logs
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .find((entry) => entry.event === "finding_decided");
    expect(decided).toMatchObject({
      msg: "finding decided",
      runId: "run-1",
      findingCode: "unsupported-claim",
      category: "grounding",
      findingSeverity: "warning",
      decision: "rejected",
    });
    expect(logs.join("\n")).not.toContain("The source dates it.");
    expect(logs.join("\n")).not.toContain("The claim needs a dated source.");
  });

  it("records a block edit", async () => {
    const recordReviewDecision = vi.fn(async () => undefined);
    await build({ recordReviewDecision, readRunReview: async () => syntheticReview });

    const response = await app.inject({
      method: "PUT",
      url: "/v1/workspaces/workspace-1/runs/run-1/edits/block-1",
      headers: { authorization },
      payload: { text: "Built TypeScript services with deterministic tests." },
    });

    expect(response.statusCode).toBe(200);
    expect(recordReviewDecision).toHaveBeenCalledWith({
      root,
      runId: "run-1",
      kind: "edit",
      targetId: "block-1",
      replacementText: "Built TypeScript services with deterministic tests.",
    });
  });

  it("refuses an unknown decision, an empty edit and an overlong rationale", async () => {
    const recordReviewDecision = vi.fn(async () => undefined);
    await build({ recordReviewDecision, readRunReview: async () => syntheticReview });

    const responses = await Promise.all([
      app.inject({
        method: "PUT",
        url: `/v1/workspaces/workspace-1/runs/run-1/findings/${findingId}/decision`,
        headers: { authorization },
        payload: { decision: "ignored" },
      }),
      app.inject({
        method: "PUT",
        url: "/v1/workspaces/workspace-1/runs/run-1/edits/block-1",
        headers: { authorization },
        payload: { text: "   " },
      }),
      app.inject({
        method: "PUT",
        url: `/v1/workspaces/workspace-1/runs/run-1/findings/${findingId}/decision`,
        headers: { authorization },
        payload: { decision: "rejected", rationale: "x".repeat(2_001) },
      }),
    ]);

    expect(responses.map((response) => response.statusCode)).toEqual([400, 400, 400]);
    expect(recordReviewDecision).not.toHaveBeenCalled();
  });

  it.each([
    ["review_closed", 409],
    ["review_target_not_found", 404],
    ["run_not_found", 404],
  ] as const)("answers the service's %s refusal with %i", async (code, status) => {
    await build({
      recordReviewDecision: async () => {
        throw new RunActionError(code, "Refused.");
      },
      readRunReview: async () => syntheticReview,
    });

    const response = await app.inject({
      method: "PUT",
      url: `/v1/workspaces/workspace-1/runs/run-1/findings/${findingId}/decision`,
      headers: { authorization },
      payload: { decision: "accepted" },
    });

    expect(response.statusCode).toBe(status);
    // A run the tenant does not have answers with the one `not_found` code the other routes use.
    expect(response.json().error.code).toBe(code === "run_not_found" ? "not_found" : code);
  });
});

describe("approve and stop", () => {
  it("approves a run, passing the owner's reason to approve past failing checks", async () => {
    const lifecycle = vi.fn(async () => ({ ...snapshot, state: "approved", approval: "approved" }));
    await build({ lifecycle } as unknown as Partial<ApplicationService>);

    const plain = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/approve",
      headers: { authorization },
      payload: {},
    });
    const overridden = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/approve",
      headers: { authorization },
      payload: { readinessOverrideRationale: "The page length is what the employer asked for." },
    });

    expect(plain.statusCode).toBe(200);
    expect(plain.json()).toMatchObject({ runId: "run-1", state: "approved", approval: "approved" });
    expect(overridden.statusCode).toBe(200);
    expect(lifecycle).toHaveBeenNthCalledWith(1, { root, runId: "run-1", action: "approve" });
    expect(lifecycle).toHaveBeenNthCalledWith(2, {
      root,
      runId: "run-1",
      action: "approve",
      readinessOverrideRationale: "The page length is what the employer asked for.",
    });
  });

  it("files a profile suggestion when an approval edit changes a pinned fact (#3167)", async () => {
    const lifecycle = vi.fn(async () => ({ ...snapshot, state: "approved", approval: "approved" }));
    const edited = {
      ...syntheticReview,
      findings: [],
      draft: {
        ...syntheticReview.draft,
        sections: [
          {
            id: "experience",
            title: "Experience",
            kind: "experience",
            blocks: [
              {
                id: "block-1",
                type: "bullet",
                text: "Led a team of 8 engineers at Example Ledger.",
                draftedText: "Led a team of 5 engineers at Example Ledger.",
                edited: true,
                claimIds: ["claim-1"],
              },
            ],
          },
        ],
      },
    } as unknown as RunReview;
    const store = createMemoryFactSuggestionStore();
    await build(
      {
        lifecycle,
        readRunReview: vi.fn(async () => edited),
        readRunInputs: vi.fn(async () => ({
          brief: null,
          profile: { profileId: "profile-1", version: 2 },
          authorDirections: true,
        })),
        getCanonicalCandidateProfile: vi.fn(async () => ({
          workspaceId: "workspace-1",
          checksum: "a".repeat(64),
          profile: {
            id: "profile-1",
            version: 2,
            facts: [
              {
                id: "fact-team",
                category: "achievement",
                field: "summary",
                value: "Led a team of 5 engineers",
                provenance: [],
              },
            ],
          },
        })),
      } as unknown as Partial<ApplicationService>,
      undefined,
      store,
    );

    const approved = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/approve",
      headers: { authorization },
      payload: {},
    });

    expect(approved.statusCode).toBe(200);
    const [suggestion] = await store.list("workspace-1", { profileId: "profile-1", limit: 10 });
    expect(suggestion).toMatchObject({
      change: { kind: "correct", value: "Led a team of 8 engineers" },
      quote: "Led a team of 8 engineers at Example Ledger.",
      origin: { kind: "review-edit", runId: "run-1", blockId: "block-1", round: 1 },
    });
    expect(logs.join("")).not.toContain("team of 8");
  });

  it("answers a blocked approval and a state conflict with 409 and their codes", async () => {
    const lifecycle = vi
      .fn()
      .mockRejectedValueOnce(
        new RunTransitionError(
          "The current artifact is not application-ready (deterministic-error).",
          "readiness_blocked",
        ),
      )
      .mockRejectedValueOnce(
        new RunTransitionError("Only a run awaiting approval can be approved."),
      );
    await build({ lifecycle } as unknown as Partial<ApplicationService>);

    const blocked = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/approve",
      headers: { authorization },
      payload: {},
    });
    const conflict = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/approve",
      headers: { authorization },
      payload: {},
    });

    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.code).toBe("readiness_blocked");
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error).toEqual({
      code: "run_state_conflict",
      message: "Only a run awaiting approval can be approved.",
    });
  });

  it("refuses approval over a blocking finding the person has not settled, as the desktop does", async () => {
    const lifecycle = vi.fn(async () => ({ ...snapshot, state: "approved", approval: "approved" }));
    const blocking = (decision: RunReview["findings"][number]["decision"]): RunReview => ({
      ...syntheticReview,
      findings: syntheticReview.findings.map((finding) => ({
        ...finding,
        severity: "error",
        decision,
      })),
    });
    const readRunReview = vi
      .fn()
      .mockResolvedValueOnce(blocking("pending"))
      .mockResolvedValueOnce(blocking("accepted"))
      .mockResolvedValueOnce(blocking("overridden"))
      .mockResolvedValueOnce(syntheticReview);
    await build({ lifecycle, readRunReview } as unknown as Partial<ApplicationService>);
    const approve = () =>
      app.inject({
        method: "POST",
        url: "/v1/workspaces/workspace-1/runs/run-1/approve",
        headers: { authorization },
        payload: {},
      });

    const pending = await approve();
    const accepted = await approve();
    const overridden = await approve();
    // A pending warning does not block approval.
    const warning = await approve();

    expect(pending.statusCode).toBe(409);
    expect(pending.json().error.code).toBe("findings_unresolved");
    expect(accepted.statusCode).toBe(409);
    expect(overridden.statusCode).toBe(200);
    expect(warning.statusCode).toBe(200);
    expect(lifecycle).toHaveBeenCalledTimes(2);
  });

  it("refuses an overlong reason before calling the service", async () => {
    const lifecycle = vi.fn();
    await build({ lifecycle } as unknown as Partial<ApplicationService>);

    const response = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/approve",
      headers: { authorization },
      payload: { readinessOverrideRationale: "x".repeat(501) },
    });

    expect(response.statusCode).toBe(400);
    expect(lifecycle).not.toHaveBeenCalled();
  });

  it("stops a run", async () => {
    const lifecycle = vi.fn(async () => ({ ...snapshot, state: "stopped" }));
    await build({ lifecycle } as unknown as Partial<ApplicationService>);

    const response = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/stop",
      headers: { authorization },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().state).toBe("stopped");
    expect(lifecycle).toHaveBeenCalledWith({ root, runId: "run-1", action: "stop" });
  });

  it("records a batch of finding decisions and answers the review once (#3680)", async () => {
    const recordReviewDecision = vi.fn(async () => undefined);
    const readRunReview = vi.fn(async () => syntheticReview);
    await build({ recordReviewDecision, readRunReview } as unknown as Partial<ApplicationService>);

    const response = await app.inject({
      method: "PUT",
      url: "/v1/workspaces/workspace-1/runs/run-1/findings/decisions",
      headers: { authorization },
      payload: {
        decisions: [
          { findingId: "run-1:finding:a:0:coverage", decision: "accepted" },
          { findingId: "run-1:finding:b:1:coverage", decision: "rejected", rationale: "Covered." },
        ],
      },
    });

    expect(response.statusCode).toBe(200);
    expect(recordReviewDecision).toHaveBeenCalledTimes(2);
    expect(recordReviewDecision).toHaveBeenLastCalledWith(
      expect.objectContaining({ decision: "rejected", rationale: "Covered." }),
    );
    expect(readRunReview).toHaveBeenCalledTimes(1);
    const empty = await app.inject({
      method: "PUT",
      url: "/v1/workspaces/workspace-1/runs/run-1/findings/decisions",
      headers: { authorization },
      payload: { decisions: [] },
    });
    expect(empty.statusCode).toBe(400);
  });

  it("sets an ended run aside and takes it back (#3687)", async () => {
    const lifecycle = vi.fn(async (_command: { readonly action: string }) => ({
      ...snapshot,
      state: "stopped",
    }));
    await build({ lifecycle } as unknown as Partial<ApplicationService>);
    for (const aside of [true, false]) {
      const response = await app.inject({
        method: "POST",
        url: "/v1/workspaces/workspace-1/runs/run-1/set-aside",
        headers: { authorization },
        payload: { aside },
      });
      expect(response.statusCode).toBe(200);
    }
    expect(lifecycle.mock.calls.map(([command]) => command.action)).toEqual([
      "set-aside",
      "take-back",
    ]);
    const invalid = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/set-aside",
      headers: { authorization },
      payload: { aside: "yes" },
    });
    expect(invalid.statusCode).toBe(400);
  });

  it("brings back a run's last checked version, queueing nothing (#3690)", async () => {
    const lifecycle = vi.fn(async () => ({ ...snapshot, state: "awaiting-approval" }));
    const enqueueRun = vi.fn(async () => undefined);
    await build({ lifecycle } as unknown as Partial<ApplicationService>, enqueueRun);

    const response = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/return-to-checked",
      headers: { authorization },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().state).toBe("awaiting-approval");
    expect(lifecycle).toHaveBeenCalledWith({ root, runId: "run-1", action: "return-to-checked" });
    expect(enqueueRun).not.toHaveBeenCalled();
  });
});

describe("revision, pause and resume", () => {
  const key = { "idempotency-key": "revision-key-0001" };

  it("moves the run to revising with the owner's direction, then queues it once per key", async () => {
    const lifecycle = vi.fn(async () => ({ ...snapshot, state: "revising", round: 2 }));
    const enqueueRun = vi.fn(async () => undefined);
    await build({ lifecycle } as unknown as Partial<ApplicationService>, enqueueRun);
    const request = {
      method: "POST" as const,
      url: "/v1/workspaces/workspace-1/runs/run-1/revision",
      headers: { authorization, ...key },
      payload: { candidateDirection: "Lead with the testing practice." },
    };

    const first = await app.inject(request);
    const retried = await app.inject(request);

    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ state: "revising", round: 2 });
    expect(retried.json()).toEqual(first.json());
    expect(lifecycle).toHaveBeenCalledOnce();
    expect(lifecycle).toHaveBeenCalledWith({
      root,
      runId: "run-1",
      action: "revision",
      candidateDirection: "Lead with the testing practice.",
    });
    // A retry queues again; the queue keeps one waiting job per run.
    expect(enqueueRun).toHaveBeenCalledTimes(2);
    expect(enqueueRun).toHaveBeenCalledWith("workspace-1", "run-1");
  });

  it("needs an Idempotency-Key and refuses an overlong direction", async () => {
    const lifecycle = vi.fn();
    await build({ lifecycle } as unknown as Partial<ApplicationService>);

    const keyless = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/revision",
      headers: { authorization },
      payload: {},
    });
    const overlong = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/revision",
      headers: { authorization, ...key },
      payload: { candidateDirection: "x".repeat(1_001) },
    });

    expect([keyless.statusCode, overlong.statusCode]).toEqual([400, 400]);
    expect(lifecycle).not.toHaveBeenCalled();
  });

  it("answers 503 when the revised run cannot be queued", async () => {
    const lifecycle = vi.fn(async () => ({ ...snapshot, state: "revising" }));
    await build({ lifecycle } as unknown as Partial<ApplicationService>, async () => {
      throw new Error("queue down");
    });

    const response = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/revision",
      headers: { authorization, ...key },
      payload: {},
    });

    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("queue_unavailable");
  });

  it("pauses a run without queueing it", async () => {
    const lifecycle = vi.fn(async () => ({ ...snapshot, state: "paused" }));
    const enqueueRun = vi.fn(async () => undefined);
    await build({ lifecycle } as unknown as Partial<ApplicationService>, enqueueRun);

    const response = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/pause",
      headers: { authorization },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().state).toBe("paused");
    expect(lifecycle).toHaveBeenCalledWith({ root, runId: "run-1", action: "pause" });
    expect(enqueueRun).not.toHaveBeenCalled();
  });

  it("lifts a pause without running a step, then queues the run", async () => {
    const releasePause = vi.fn(async () => ({ ...snapshot, state: "drafting" }));
    const status = vi.fn(async () => ({ ...snapshot, state: "paused" }));
    const enqueueRun = vi.fn(async () => undefined);
    await build({ releasePause, status } as unknown as Partial<ApplicationService>, enqueueRun);

    const response = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/resume",
      headers: { authorization, "idempotency-key": "resume-key-0001" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().state).toBe("drafting");
    expect(releasePause).toHaveBeenCalledWith({ root, runId: "run-1" });
    expect(enqueueRun).toHaveBeenCalledWith("workspace-1", "run-1");
  });

  it("queues a revising run again without lifting a pause it does not have", async () => {
    const releasePause = vi.fn(async () => ({ ...snapshot, state: "drafting" }));
    const status = vi.fn(async () => ({ ...snapshot, state: "revising", round: 2 }));
    const enqueueRun = vi.fn(async () => undefined);
    await build({ releasePause, status } as unknown as Partial<ApplicationService>, enqueueRun);

    const response = await app.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/resume",
      headers: { authorization, "idempotency-key": "resume-key-0002" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ state: "revising", round: 2 });
    expect(releasePause).not.toHaveBeenCalled();
    expect(enqueueRun).toHaveBeenCalledWith("workspace-1", "run-1");
  });
});
