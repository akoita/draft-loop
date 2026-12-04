import type { ApplicationService } from "@draft-loop/application";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildApi } from "./app.js";

const ownerToken = "owner-token-for-tests-0123456789abcdef";
const authorization = `Bearer ${ownerToken}`;
const root = "/tenants/owner/workspaces/workspace-1";
const url = "/v1/workspaces/workspace-1/runs/run-1/findings-report";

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
  writerCalls: [],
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

const run = { state: "awaiting-approval", round: 2, updatedAt: "2026-12-04T00:00:00.000Z" };
const snapshot = { ...run, executionHistory: [] };

function reads(overrides: Partial<ApplicationService> = {}): Partial<ApplicationService> {
  return {
    readWorkspace: async () => ({}) as never,
    readRunRecord: async () => record,
    status: (async () => snapshot) as never,
    readRunModels: async () => undefined,
    readRunRequirements: async () => [{ id: "r1", text: "Fictional requirement" }],
    readRunRequirementEvidence: async () => undefined,
    ...overrides,
  };
}

describe("findings report route", () => {
  it("returns the report as JSON by default, uncached", async () => {
    const readRunRecord = vi.fn(async () => record);
    await build(reads({ readRunRecord }));
    const response = await app.inject({ method: "GET", url, headers: { authorization } });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.json()).toMatchObject({
      version: 1,
      runId: "run-1",
      run,
      summary: { findings: 1, blocking: 1, open: 0 },
      coverage: [{ requirementId: "r1", text: "Fictional requirement", evidence: [] }],
      findings: [{ round: 1, code: "missing-metric", decision: "rejected", change: "new" }],
    });
    expect(readRunRecord).toHaveBeenCalledWith({ root, runId: "run-1" });
  });

  it("downloads Markdown and CSV as files", async () => {
    await build(reads());
    const markdown = await app.inject({
      method: "GET",
      url: `${url}?format=markdown`,
      headers: { authorization },
    });
    expect(markdown.statusCode).toBe(200);
    expect(markdown.headers["content-type"]).toContain("text/markdown");
    expect(markdown.headers["content-disposition"]).toContain("findings-run-1.md");
    expect(markdown.body).toContain("A fictional finding.");
    const csv = await app.inject({
      method: "GET",
      url: `${url}?format=csv`,
      headers: { authorization },
    });
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.body.split("\r\n")[1]).toContain("missing-metric");
  });

  it("answers 404 for an unknown run and 400 for an unknown format", async () => {
    await build(reads({ readRunRecord: async () => undefined }));
    const missing = await app.inject({ method: "GET", url, headers: { authorization } });
    expect(missing.statusCode).toBe(404);
    const wrong = await app.inject({
      method: "GET",
      url: `${url}?format=pdf`,
      headers: { authorization },
    });
    expect(wrong.statusCode).toBe(400);
  });

  it("never reads the run of a workspace the caller cannot read", async () => {
    const readRunRecord = vi.fn(async () => record);
    await build(
      reads({
        readWorkspace: async () => {
          throw new Error("not this caller's workspace");
        },
        readRunRecord,
      }),
    );
    const response = await app.inject({ method: "GET", url, headers: { authorization } });
    expect(response.statusCode).toBeGreaterThanOrEqual(400);
    expect(response.body).not.toContain("A fictional finding.");
    expect(readRunRecord).not.toHaveBeenCalled();
  });

  it("downloads the run for analysis as a zip with the report and every draft version", async () => {
    const draft = (version: number, text: string) => ({
      id: `artifact-${version}`,
      version,
      createdAt: "2026-12-04T00:00:00.000Z",
      sections: [
        {
          id: "s1",
          title: "Summary",
          blocks: [{ id: "b1", type: "paragraph", text, claimIds: [] }],
        },
      ],
      claims: [],
      decisions: [],
    });
    await build(
      reads({
        status: (async () => ({
          ...snapshot,
          executionHistory: [
            { step: "author", output: draft(1, "First fictional summary.") },
            { step: "revision", output: draft(2, "Second fictional summary.") },
          ],
        })) as never,
      }),
    );
    const response = await app.inject({
      method: "GET",
      url: "/v1/workspaces/workspace-1/runs/run-1/analysis",
      headers: { authorization },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toBe("application/zip");
    expect(response.headers["content-disposition"]).toContain("analysis-run-1.zip");
    const body = response.rawPayload;
    expect(body.subarray(0, 2).toString()).toBe("PK");
    for (const name of [
      "README.md",
      "findings-report.md",
      "findings.csv",
      "findings-report.json",
      "drafts/v1.md",
      "drafts/v2.md",
      "changes/v1-to-v2.diff",
    ]) {
      expect(body.includes(Buffer.from(name))).toBe(true);
    }
  });

  it("refuses a caller without a token", async () => {
    await build({});
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
  });
});
