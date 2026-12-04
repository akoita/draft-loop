import type { ApplicationService } from "@draft-loop/application";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildApi } from "./app.js";

const ownerToken = "owner-token-for-tests-0123456789abcdef";
const authorization = `Bearer ${ownerToken}`;
const root = "/tenants/owner/workspaces/workspace-1";
const url = "/v1/workspaces/workspace-1/runs/run-1/record";

const record = {
  runId: "run-1",
  applicationPlan: null,
  rounds: [
    {
      number: 1,
      state: "revising",
      findings: [
        {
          id: "run-1:round:1:finding:0:missing-metric",
          code: "missing-metric",
          category: "quality",
          severity: "blocking",
          message: "A fictional finding.",
          decision: "rejected" as const,
          requirementId: "r1",
        },
      ],
    },
    { number: 2, state: "awaiting-approval", findings: [] },
  ],
  promptVersions: { author: "cli-author-v17", critic: "cli-critic-v9" },
  writerCalls: [
    {
      round: 1,
      step: "author" as const,
      status: "completed",
      draftSizes: {
        proposedSections: 5,
        proposedBlocks: 20,
        keptSections: 5,
        keptBlocks: 18,
        removedBlocks: 2,
        shortenedBlocks: 1,
        omittedRequiredSections: 0,
        revisedRejectedProposal: false,
      },
    },
  ],
};

function scriptedService(methods: Partial<ApplicationService>): ApplicationService {
  return new Proxy(methods, {
    get: (target, name) =>
      (target as Record<string | symbol, unknown>)[name] ??
      (() => {
        throw new Error(`unexpected service call: ${String(name)}`);
      }),
  }) as ApplicationService;
}

let app: FastifyInstance;

async function build(methods: Partial<ApplicationService>): Promise<void> {
  app = await buildApi({
    ownerToken,
    application: {
      service: scriptedService(methods),
      workspaceRoot: (workspaceId) => `/tenants/owner/workspaces/${workspaceId}`,
      enqueueRun: async () => undefined,
      budgetCeiling: { maxRounds: 5, maxCostUsd: 3, maxDurationMs: 1_800_000 },
      monthUsage: async () => [],
    },
  });
}

afterEach(async () => {
  await app.close();
});

describe("run record route", () => {
  it("returns every round's findings, the plan and the prompt versions", async () => {
    const readWorkspace = vi.fn(async () => ({}) as never);
    const readRunRecord = vi.fn(async () => record);
    await build({ readWorkspace, readRunRecord });
    const response = await app.inject({ method: "GET", url, headers: { authorization } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(record);
    expect(readWorkspace).toHaveBeenCalledWith(root);
    expect(readRunRecord).toHaveBeenCalledWith({ root, runId: "run-1" });
  });

  it("answers 404 for an unknown run", async () => {
    await build({ readWorkspace: async () => ({}) as never, readRunRecord: async () => undefined });
    const response = await app.inject({ method: "GET", url, headers: { authorization } });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: "not_found" } });
  });

  it("never reads the record of a workspace the caller cannot read", async () => {
    const readRunRecord = vi.fn(async () => record);
    await build({
      readWorkspace: async () => {
        throw new Error("not this caller's workspace");
      },
      readRunRecord,
    });
    const response = await app.inject({ method: "GET", url, headers: { authorization } });
    expect(response.statusCode).toBeGreaterThanOrEqual(400);
    expect(response.body).not.toContain("A fictional finding.");
    expect(readRunRecord).not.toHaveBeenCalled();
  });

  it("refuses a caller without a token and an unsafe run id", async () => {
    await build({});
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
    const unsafe = await app.inject({
      method: "GET",
      url: "/v1/workspaces/workspace-1/runs/..%2Fx/record",
      headers: { authorization },
    });
    expect(unsafe.statusCode).toBe(400);
  });
});
