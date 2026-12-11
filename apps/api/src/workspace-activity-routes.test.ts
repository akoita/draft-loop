import type { ApplicationService } from "@draft-loop/application";
import { CliUserError } from "@draft-loop/application";
import { createMemoryWorkspaceActivityStore } from "@draft-loop/storage/workspace-activity";
import Fastify, { type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { afterEach, describe, expect, it } from "vitest";

import { buildApi } from "./app.js";
import { registerWorkspaceActivityRoutes } from "./workspace-activity-routes.js";

const ownerToken = "owner-token-for-tests-0123456789abcdef";
const authorization = `Bearer ${ownerToken}`;
const feed = "/v1/workspaces/workspace-1/activity";

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

const readWorkspace = (async (root: string) => {
  if (!root.endsWith("/workspace-1")) {
    throw new CliUserError("Workspace not found.");
  }
  return {};
}) as unknown as ApplicationService["readWorkspace"];

describe("workspace activity feed (#3559)", () => {
  it("starts a new tab from now, then returns what happened after its cursor", async () => {
    const workspaceActivity = createMemoryWorkspaceActivityStore();
    await workspaceActivity.append({
      workspaceId: "workspace-1",
      kind: "run_started",
      actor: { kind: "agent", clientId: "chatgpt" },
      runId: "run-0",
      applicationId: null,
    });
    app = await buildApi({
      ownerToken,
      logger: false,
      application: {
        service: { readWorkspace } as unknown as ApplicationService,
        workspaceRoot: (workspaceId) => `/tenants/owner/workspaces/${workspaceId}`,
        enqueueRun: async () => undefined,
        budgetCeiling: { maxRounds: 5, maxCostUsd: 3, maxDurationMs: 1_800_000 },
        monthUsage: async () => [],
      },
      workspaceActivity,
    });

    const opened = await app.inject({ method: "GET", url: feed, headers: { authorization } });
    expect(opened.statusCode).toBe(200);
    expect(opened.json()).toEqual({ events: [], cursor: 1 });

    await workspaceActivity.append({
      workspaceId: "workspace-1",
      kind: "run_awaiting_approval",
      actor: { kind: "service" },
      runId: "run-1",
      applicationId: "app-1",
    });
    const next = await app.inject({
      method: "GET",
      url: `${feed}?after=1`,
      headers: { authorization },
    });
    expect(next.statusCode).toBe(200);
    const body = next.json();
    expect(body.cursor).toBe(2);
    expect(body.events).toEqual([
      {
        sequence: 2,
        kind: "run_awaiting_approval",
        actor: { kind: "service", client_id: null },
        run_id: "run-1",
        application_id: "app-1",
        created_at: expect.any(String),
      },
    ]);

    const other = await app.inject({
      method: "GET",
      url: "/v1/workspaces/workspace-2/activity?after=0",
      headers: { authorization },
    });
    expect(other.statusCode).toBeGreaterThanOrEqual(400);
    expect(other.body).not.toContain("run_awaiting_approval");
    const anonymous = await app.inject({ method: "GET", url: feed });
    expect(anonymous.statusCode).toBe(401);
    const bad = await app.inject({
      method: "GET",
      url: `${feed}?after=-1`,
      headers: { authorization },
    });
    expect(bad.statusCode).toBe(400);
  });

  it("records each successful change, the person's own as person, and nothing for reads or refusals", async () => {
    const store = createMemoryWorkspaceActivityStore();
    const server = Fastify();
    app = server;
    server.setValidatorCompiler(validatorCompiler);
    server.setSerializerCompiler(serializerCompiler);
    server.decorateRequest("agentToken", undefined);
    server.addHook("onRequest", async (request) => {
      const client = request.headers["x-agent-client"];
      if (request.headers["x-agent"] !== undefined) {
        request.agentToken = {
          id: "dlat_1",
          workspaceId: "workspace-1",
          scopes: ["runs:start"],
          ...(typeof client === "string" ? { clientId: client } : {}),
        };
      }
    });
    // Routes registered before the feed still record, as in the API.
    server.post("/v1/workspaces/:workspaceId/runs", async (_request, reply) =>
      reply.code(201).send({ runId: "run-9", workspaceId: "workspace-1" }),
    );
    server.put(
      "/v1/workspaces/:workspaceId/runs/:runId/findings/:findingId/decision",
      async (request, reply) =>
        request.headers["x-refuse"] === undefined
          ? { ok: true }
          : reply.code(409).send({ error: { code: "conflict" } }),
    );
    server.get("/v1/workspaces/:workspaceId/runs/:runId", async () => ({ ok: true }));
    server.post("/v1/workspaces/:workspaceId/applications", async (_request, reply) =>
      reply.code(201).send({ id: "app-7", name: "Job" }),
    );
    registerWorkspaceActivityRoutes(server, {
      service: { readWorkspace } as unknown as ApplicationService,
      workspaceRoot: (workspaceId) => `/tenants/owner/workspaces/${workspaceId}`,
      activityFor: () => store,
    });

    const agent = { "x-agent": "1", "x-agent-client": "https://chatgpt.com" };
    await server.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs",
      headers: agent,
      payload: { applicationId: "app-3" },
    });
    await server.inject({
      method: "PUT",
      url: "/v1/workspaces/workspace-1/runs/run-9/findings/f-1/decision",
      headers: { "x-agent": "1" },
    });
    // A refusal and a read record nothing.
    await server.inject({
      method: "PUT",
      url: "/v1/workspaces/workspace-1/runs/run-9/findings/f-1/decision",
      headers: { ...agent, "x-refuse": "1" },
    });
    await server.inject({
      method: "GET",
      url: "/v1/workspaces/workspace-1/runs/run-9",
      headers: agent,
    });
    // The person's own session, from another tab (#3776).
    await server.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs",
      payload: { applicationId: "app-3" },
    });
    await server.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/applications",
      headers: agent,
      payload: { jobText: "x" },
    });

    const page = await store.listAfter("workspace-1", 0, 100);
    expect(
      page.events.map(({ kind, actor, runId, applicationId }) => ({
        kind,
        actor,
        runId,
        applicationId,
      })),
    ).toEqual([
      {
        kind: "run_started",
        actor: { kind: "agent", clientId: "https://chatgpt.com" },
        runId: "run-9",
        applicationId: "app-3",
      },
      {
        kind: "findings_decided",
        actor: { kind: "agent", clientId: null },
        runId: "run-9",
        applicationId: null,
      },
      {
        kind: "run_started",
        actor: { kind: "person" },
        runId: "run-9",
        applicationId: "app-3",
      },
      {
        kind: "application_added",
        actor: { kind: "agent", clientId: "https://chatgpt.com" },
        runId: null,
        applicationId: "app-7",
      },
    ]);
  });

  it("never fails the agent's request when the event cannot be saved", async () => {
    const errors: unknown[] = [];
    const server = Fastify();
    app = server;
    server.setValidatorCompiler(validatorCompiler);
    server.setSerializerCompiler(serializerCompiler);
    server.decorateRequest("agentToken", undefined);
    server.addHook("onRequest", async (request) => {
      request.agentToken = { id: "dlat_1", workspaceId: "workspace-1", scopes: ["review:decide"] };
    });
    server.post("/v1/workspaces/:workspaceId/runs/:runId/stop", async () => ({ stopped: true }));
    registerWorkspaceActivityRoutes(server, {
      service: { readWorkspace } as unknown as ApplicationService,
      workspaceRoot: (workspaceId) => workspaceId,
      activityFor: () => ({
        append: async () => {
          throw new Error("database down");
        },
        listAfter: async () => ({ events: [], cursor: 0 }),
      }),
      onRecordError: (error) => errors.push(error),
    });
    const stopped = await server.inject({
      method: "POST",
      url: "/v1/workspaces/workspace-1/runs/run-1/stop",
    });
    expect(stopped.statusCode).toBe(200);
    expect(stopped.json()).toEqual({ stopped: true });
    expect(errors).toHaveLength(1);
  });
});
