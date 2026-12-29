import type {
  ApplicationService,
  ApplicationView,
  WorkspaceDescriptor,
} from "@draft-loop/application";
import type { RunSnapshot } from "@draft-loop/orchestrator";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildApi } from "./app.js";
import { scriptedService } from "./shared.test-support.js";

const ownerToken = "owner-token-for-tests-0123456789abcdef";
const headers = { authorization: `Bearer ${ownerToken}` };
const at = "2026-12-29T10:00:00.000Z";
const materialId = `cvm_${"0".repeat(32)}`;
const base = "/v1/workspaces/workspace-1";

type Material = Awaited<ReturnType<NonNullable<ApplicationService["readCvWritingMaterial"]>>>;

// An invented career.
const material = {
  id: materialId,
  context: {
    id: "context",
    workspaceId: "workspace-1",
    language: "en",
    jobDescription: "Role: Billing engineer",
    candidateInstructions: "",
    evidenceManifest: [{ id: "career", path: "/private/career.md", checksum: "a".repeat(64) }],
    requirements: [{ id: "billing", text: "Billing systems", priority: "high" }],
    outputConstraints: { format: "pdf", requiredSections: [] },
  },
  evidence: [
    "Ada Example, ada@example.com",
    "Led the billing migration at Northwind, March 2021, team of four.",
  ].map((text, ordinal) => ({
    id: `chunk-${ordinal}`,
    workspaceId: "workspace-1",
    sourceId: "career",
    ordinal,
    lineStart: ordinal + 1,
    lineEnd: ordinal + 1,
    checksum: "b".repeat(64),
    text,
    rank: ordinal,
  })),
} as unknown as Material;

const reviewed = { briefId: "brief-1", latestVersion: 2, status: "reviewed", createdAt: at };
const applicationView = (briefs: readonly object[]) =>
  ({ id: "app-1", briefs, runs: [], exports: [] }) as unknown as ApplicationView;
const descriptor = {
  id: "workspace-1",
  root: "/tenants/owner/workspaces/workspace-1",
  maxRounds: 2,
  maxCostUsd: 2,
  maxDurationMs: 600_000,
  author: { company: "anthropic", model: "claude-haiku-5-5" },
  critic: { company: "openai", model: "gpt-6-luna" },
} as WorkspaceDescriptor;

const written = (text: string, sources: readonly string[] = ["E2"]) => ({
  material_id: materialId,
  cv: {
    sections: [
      {
        title: "Experience",
        kind: "experience",
        lines: [{ type: "bullet", text, sources: [...sources] }],
      },
    ],
  },
});
const trueCv = written("Led the billing migration at Northwind in March 2021.");

let app: FastifyInstance;
afterEach(async () => app.close());

async function build(options: { readonly on?: boolean; readonly briefs?: readonly object[] } = {}) {
  const begin = vi.fn(
    async (_command: unknown) =>
      ({
        runId: "run-1",
        workspaceId: "workspace-1",
        contextSnapshotId: "context-1",
        state: "drafting",
        round: 0,
        currentStep: null,
        artifact: null,
        findings: [],
        totalCostUsd: 0,
        executionHistory: [],
        approval: "pending",
        startedAt: at,
        updatedAt: at,
        lastError: null,
      }) as unknown as RunSnapshot,
  );
  app = await buildApi({
    ownerToken,
    ...(options.on === false ? {} : { assistantCv: true }),
    application: {
      service: scriptedService({
        listCanonicalCandidateProfileVersions: async () => [],
        readWorkspace: async () => descriptor,
        getApplication: async ({ applicationId }) =>
          applicationId === "app-1" ? applicationView(options.briefs ?? [reviewed]) : undefined,
        readCvWritingMaterial: async () => material,
        begin,
      }),
      workspaceRoot: (workspaceId) => `/tenants/owner/workspaces/${workspaceId}`,
      enqueueRun: async () => undefined,
      budgetCeiling: { maxRounds: 5, maxCostUsd: 3, maxDurationMs: 1_800_000 },
      monthUsage: async () => [],
    },
  });
  return { begin };
}

const read = (query = "", application = "app-1") =>
  app.inject({ url: `${base}/applications/${application}/cv-material${query}`, headers });
const check = (payload: object) =>
  app.inject({ method: "POST", url: `${base}/applications/app-1/cv-check`, headers, payload });
const start = (submittedCv: object) =>
  app.inject({
    method: "POST",
    url: `${base}/runs`,
    headers: { ...headers, "idempotency-key": "start-0001" },
    payload: {
      applicationId: "app-1",
      opportunityBrief: { briefId: "brief-1", version: 2 },
      submittedCv,
    },
  });

describe("a CV the candidate's assistant writes", () => {
  it("is not served unless the deployment turns it on", async () => {
    const { begin } = await build({ on: false });

    expect((await read()).statusCode).toBe(404);
    expect((await check(trueCv)).statusCode).toBe(404);
    expect((await start(trueCv)).statusCode).toBe(400);
    expect(begin).not.toHaveBeenCalled();
  });

  it("gives the material with short ids and no local path", async () => {
    await build();
    const response = await read();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      material_id: materialId,
      page: 1,
      pages: 1,
      job: { description: "Role: Billing engineer" },
      passages: [{ source: "source-1", passages: { E1: "Ada Example, ada@example.com" } }],
    });
    expect(response.body).not.toContain("/private/");
    expect((await read("?page=2")).statusCode).toBe(404);
    expect((await read("", "app-2")).statusCode).toBe(404);
  });

  it("waits for the job's requirements to be reviewed", async () => {
    await build({ briefs: [{ ...reviewed, status: "draft" }] });
    const response = await read();

    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe("brief_not_reviewed");
  });

  it("answers a check with the reasons, and refuses a CV written from other material", async () => {
    await build();
    const bad = await check(written("Led a team of 90."));

    expect(bad.json()).toMatchObject({ accepted: false, refused: [{ line: "L1" }] });
    expect((await check(trueCv)).json()).toMatchObject({ accepted: true, refused: [] });
    const other = await check({ ...trueCv, material_id: `cvm_${"1".repeat(32)}` });
    expect(other.statusCode).toBe(409);
    expect(other.json().error.code).toBe("cv_material_changed");
  });

  it("starts a run on the CV with the run's own passage ids", async () => {
    const { begin } = await build();
    const response = await start(trueCv);

    expect(response.statusCode).toBe(201);
    expect(begin).toHaveBeenCalledWith(
      expect.objectContaining({
        submittedCv: {
          sections: [
            expect.objectContaining({ lines: [expect.objectContaining({ sources: ["chunk-1"] })] }),
          ],
        },
      }),
    );
  });

  it("starts nothing for a CV the check refuses", async () => {
    const { begin } = await build();
    const response = await start(written("Led a team of 90."));

    expect(response.statusCode).toBe(422);
    expect(response.json().error).toMatchObject({
      code: "cv_lines_refused",
      message: expect.stringContaining("L1"),
    });
    expect(begin).not.toHaveBeenCalled();
  });
});
