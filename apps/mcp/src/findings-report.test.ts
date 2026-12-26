import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";

import { createWorkJournalApi, createWorkspaceApiCall } from "./client.js";
import { createReviewApi } from "./review.js";
import { createWorkJournalMcpServer } from "./server.js";
import { toolScopes } from "./tool-scopes.js";

const base = "http://127.0.0.1:8080/v1/workspaces/owner";
const report = { version: 1, runId: "run_fixture_01", findings: [] };

async function connect() {
  const requests: string[] = [];
  const config = {
    baseUrl: "http://127.0.0.1:8080",
    workspaceId: "owner",
    token: async () => "dlagent_fixture",
    fetch: (async (url: string, init: RequestInit) => {
      requests.push(`${init.method ?? "GET"} ${url}`);
      if (url === `${base}/runs/run_fixture_01/findings-report?format=json`) {
        return new Response(JSON.stringify(report), {
          headers: { "content-type": "application/json" },
        });
      }
      if (url === `${base}/runs/run_fixture_01/findings-report?format=markdown`) {
        return new Response("# Findings report: run run_fixture_01\n", {
          headers: { "content-type": "text/markdown; charset=utf-8" },
        });
      }
      return new Response("{}", { status: 404 });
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
    createReviewApi(createWorkspaceApiCall(config)),
  );
  const client = new Client({ name: "test-host", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, requests };
}

describe("get_findings_report", () => {
  it("is read-only under review:read and returns the JSON report by default", async () => {
    const { client, requests } = await connect();
    const tool = (await client.listTools()).tools.find(
      ({ name }) => name === "get_findings_report",
    );
    expect(tool?.annotations?.readOnlyHint).toBe(true);
    expect(tool?.description).toContain("review:read");
    expect(tool?.description).toContain("requirements and responsibilities apart");
    expect(toolScopes.get_findings_report).toBe("review:read");
    const answer = await client.callTool({
      name: "get_findings_report",
      arguments: { run_id: "run_fixture_01" },
    });
    expect(answer.isError).toBeFalsy();
    expect(JSON.parse((answer.content as { text: string }[])[0]?.text ?? "")).toEqual(report);
    expect(requests).toEqual([`GET ${base}/runs/run_fixture_01/findings-report?format=json`]);
    await client.close();
  });

  it("returns the Markdown report as text", async () => {
    const { client } = await connect();
    const answer = await client.callTool({
      name: "get_findings_report",
      arguments: { run_id: "run_fixture_01", format: "markdown" },
    });
    expect((answer.content as { text: string }[])[0]?.text).toContain("# Findings report");
    await client.close();
  });

  it("refuses an id that is not a run id without calling the API", async () => {
    const { client, requests } = await connect();
    const answer = await client.callTool({
      name: "get_findings_report",
      arguments: { run_id: "../settings" },
    });
    expect(answer.isError).toBe(true);
    expect(requests).toEqual([]);
    await client.close();
  });
});
