import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";

import { createDraftLoopMcpServer } from "./remote.js";
import { runCardHtml, runCardMimeType, runCardUri } from "./run-card.js";

async function connect() {
  const server = createDraftLoopMcpServer({
    baseUrl: "https://app.example.test",
    workspaceId: "owner",
    token: async () => "dlagent_fixture",
    fetch: (async () => new Response("{}", { status: 404 })) as typeof fetch,
  });
  const client = new Client({ name: "test-host", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

describe("run card (#3408)", () => {
  it("is offered on get_run_status and get_review", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    for (const name of ["get_run_status", "get_review"]) {
      const tool = tools.find((each) => each.name === name);
      expect(tool?._meta, name).toEqual({ ui: { resourceUri: runCardUri } });
    }
    await client.close();
  });

  it("serves a self-contained MCP Apps page that reaches no other origin", async () => {
    const client = await connect();
    const { contents } = await client.readResource({ uri: runCardUri });
    const page = contents[0];
    expect(page?.mimeType).toBe(runCardMimeType);
    expect(page?._meta).toMatchObject({ ui: { csp: { connectDomains: [], resourceDomains: [] } } });
    const html = String((page as { text?: string }).text);
    expect(html).toContain('"appUrl":"https://app.example.test/"');
    expect(html).toContain("ui/initialize");
    expect(html).toContain('name: "decide_findings"');
    expect(html).not.toMatch(/name: "approve/u);
    // Hosts sandbox the card without allow-forms, so a <form> submission would be blocked.
    expect(html).not.toContain('createElement("form")');
    expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=|fetch\(/u);
    await client.close();
  });

  it("keeps a hostile address from closing its script", () => {
    expect(runCardHtml("https://x.test/</script><script>alert(1)</script>")).not.toContain(
      "</script><script>alert(1)",
    );
  });
});
