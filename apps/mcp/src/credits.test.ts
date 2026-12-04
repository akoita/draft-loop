import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";

import { createWorkJournalApi, createWorkspaceApiCall } from "./client.js";
import { createCreditsApi } from "./credits.js";
import { createWorkJournalMcpServer } from "./server.js";

const base = "http://127.0.0.1:8080/v1/workspaces/owner";
const json =
  (body: unknown, status = 200) =>
  () =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function connect(answers: Record<string, () => Response>) {
  const requests: string[] = [];
  const config = {
    baseUrl: "http://127.0.0.1:8080",
    workspaceId: "owner",
    token: async () => "dlagent_fixture",
    fetch: (async (url: string, init: RequestInit) => {
      requests.push(`${init.method ?? "GET"} ${url}`);
      const reply = answers[url];
      return reply === undefined
        ? json({ error: { code: "not_found", message: "No such route." } }, 404)()
        : reply();
    }) as typeof fetch,
  };
  const server = createWorkJournalMcpServer(
    createWorkJournalApi(config),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    createCreditsApi(createWorkspaceApiCall(config)),
  );
  const client = new Client({ name: "test-host", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, requests };
}

describe("get_credits", () => {
  it("reads the balance and a run's cost, and points to Redakloop to buy", async () => {
    const { client, requests } = await connect({
      [`${base}/credits`]: json({
        unlimited: false,
        remaining: 19,
        allowance: 20,
        used: 1,
        reserved: 0,
        periodEnd: "2027-01-01",
        warning: false,
      }),
      [`${base}/runs/run_fixture_01/usage`]: json({
        runId: "run_fixture_01",
        workspaceId: "owner",
        calls: 6,
        inputTokens: 1,
        outputTokens: 1,
        estimatedUsd: 0.37,
        unpricedCalls: 0,
        lines: [],
      }),
    });
    const { tools } = await client.listTools();
    const tool = tools.find((each) => each.name === "get_credits");
    expect(tool?.annotations?.readOnlyHint).toBe(true);
    expect(tool?.description).toContain("applications:read");

    const answer = await client.callTool({
      name: "get_credits",
      arguments: { run_id: "run_fixture_01" },
    });
    expect(answer.structuredContent).toMatchObject({
      balance: { remaining: 19, allowance: 20, low: false, period_end: "2027-01-01" },
      run: { run_id: "run_fixture_01", estimated_usd: 0.37, calls: 6 },
    });
    expect((answer.structuredContent as { note: string }).note).toContain("only in Redakloop");
    expect(requests).toHaveLength(2);
    await client.close();
  });

  it("answers no balance on a server that keeps no credits", async () => {
    const { client } = await connect({});
    const answer = await client.callTool({ name: "get_credits", arguments: {} });
    expect(answer.isError).toBeFalsy();
    expect(answer.structuredContent).toMatchObject({
      balance: null,
      run: null,
      note: "This server keeps no credits.",
    });
    await client.close();
  });
});
