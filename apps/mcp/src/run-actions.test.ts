import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";

import { createWorkJournalApi, createWorkspaceApiCall } from "./client.js";
import { createRunActionsApi } from "./run-actions.js";
import { createWorkJournalMcpServer } from "./server.js";

const base = "http://127.0.0.1:8080/v1/workspaces/owner/runs/run_fixture_01";
const run = (state: string) => ({ runId: "run_fixture_01", state, round: 2 });

async function connect() {
  const requests: { method: string; url: string; key: string | null; body: unknown }[] = [];
  const config = {
    baseUrl: "http://127.0.0.1:8080",
    workspaceId: "owner",
    token: async () => "dlagent_fixture",
    fetch: (async (url: string, init: RequestInit) => {
      const headers = (init.headers ?? {}) as Record<string, string>;
      requests.push({
        method: init.method ?? "GET",
        url,
        key: headers["idempotency-key"] ?? null,
        body: init.body === undefined ? null : JSON.parse(String(init.body)),
      });
      const state = url.endsWith("/stop")
        ? "stopped"
        : url.endsWith("/pause")
          ? "paused"
          : "revising";
      return new Response(JSON.stringify(run(url === base ? "awaiting-approval" : state)), {
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch,
  };
  const args: unknown[] = Array.from({ length: 13 }, () => undefined);
  args.push(createRunActionsApi(createWorkspaceApiCall(config)));
  const server = (
    createWorkJournalMcpServer as (
      ...all: unknown[]
    ) => ReturnType<typeof createWorkJournalMcpServer>
  )(createWorkJournalApi(config), ...args);
  const client = new Client({ name: "test-host", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, requests };
}

describe("run action tools (#3412)", () => {
  it("name the review:decide scope, and only stop is destructive", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    for (const name of [
      "request_revision",
      "pause_run",
      "resume_run",
      "stop_run",
      "return_to_checked_version",
    ]) {
      const tool = tools.find((each) => each.name === name);
      expect(tool?.description, name).toContain("review:decide");
      expect(tool?.annotations?.destructiveHint, name).toBe(name === "stop_run");
    }
    await client.close();
  });

  it("asks for a round once per round, with the candidate's direction", async () => {
    const { client, requests } = await connect();
    const answer = await client.callTool({
      name: "request_revision",
      arguments: { run_id: "run_fixture_01", direction: "Lead with the evaluation work." },
    });
    expect(answer.structuredContent).toMatchObject({ state: "revising", round: 2 });
    expect(requests).toEqual([
      { method: "GET", url: base, key: null, body: null },
      {
        method: "POST",
        url: `${base}/revision`,
        key: "agent-revision-2-run_fixture_01",
        body: { candidateDirection: "Lead with the evaluation work." },
      },
    ]);
    await client.close();
  });

  it("buys a round past the limits only when told to, under a key of its own", async () => {
    const { client, requests } = await connect();
    await client.callTool({
      name: "request_revision",
      arguments: { run_id: "run_fixture_01", extra_round: true },
    });
    expect(requests.at(-1)).toEqual({
      method: "POST",
      url: `${base}/revision`,
      key: "agent-extra-round-2-run_fixture_01",
      body: { extraRound: true },
    });
    await client.close();
  });

  it("stops and pauses without a key", async () => {
    const { client, requests } = await connect();
    await client.callTool({ name: "stop_run", arguments: { run_id: "run_fixture_01" } });
    await client.callTool({ name: "pause_run", arguments: { run_id: "run_fixture_01" } });
    await client.callTool({
      name: "return_to_checked_version",
      arguments: { run_id: "run_fixture_01" },
    });
    expect(requests.map((each) => `${each.method} ${each.url} ${each.key}`)).toEqual([
      `POST ${base}/stop null`,
      `POST ${base}/pause null`,
      `POST ${base}/return-to-checked null`,
    ]);
    await client.close();
  });
});
