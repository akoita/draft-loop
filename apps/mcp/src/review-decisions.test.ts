import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";

import { createWorkJournalApi, createWorkspaceApiCall } from "./client.js";
import type { RunReviewBody } from "./review.js";
import { createReviewDecisionsApi } from "./review-decisions.js";
import { createWorkJournalMcpServer } from "./server.js";

const base = "http://127.0.0.1:8080/v1/workspaces/owner/runs/run_fixture_01";
const finding = "run_fixture_01:finding:abc:0:unsupported-claim";
const review: RunReviewBody = {
  run: { runId: "run_fixture_01", state: "awaiting-approval", round: 2, approval: "pending" },
  draft: null,
  findings: [
    {
      id: finding,
      code: "unsupported-claim",
      category: "evidence",
      severity: "error",
      message: "A fictional unsupported claim.",
      decision: "overridden",
    },
  ],
  readiness: null,
  approvalCheck: null,
  candidateDirection: null,
};

async function connect(reply: (url: string, init: RequestInit) => Response) {
  const requests: { url: string; body: unknown }[] = [];
  const config = {
    baseUrl: "http://127.0.0.1:8080",
    workspaceId: "owner",
    token: async () => "dlagent_fixture",
    fetch: (async (url: string, init: RequestInit) => {
      requests.push({ url, body: init.body === undefined ? null : JSON.parse(String(init.body)) });
      return reply(url, init);
    }) as typeof fetch,
  };
  const args: unknown[] = Array.from({ length: 12 }, () => undefined);
  args.push(createReviewDecisionsApi(createWorkspaceApiCall(config)));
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

const ok = () =>
  new Response(JSON.stringify(review), { headers: { "content-type": "application/json" } });

describe("review decision tools (#3410, #3411)", () => {
  it("are writes that name the review:decide scope", async () => {
    const { client } = await connect(ok);
    const { tools } = await client.listTools();
    for (const name of ["decide_findings", "edit_draft_block"]) {
      const tool = tools.find((each) => each.name === name);
      expect(tool?.annotations?.readOnlyHint, name).toBe(false);
      expect(tool?.description, name).toContain("review:decide");
    }
    await client.close();
  });

  it("records a known gap as an override with the candidate's reason", async () => {
    const { client, requests } = await connect(ok);
    const answer = await client.callTool({
      name: "decide_findings",
      arguments: {
        run_id: "run_fixture_01",
        decisions: [{ finding_id: finding, decision: "known_gap", reason: "Never led 12." }],
      },
    });
    expect(answer.isError).toBeFalsy();
    expect(requests).toEqual([
      {
        url: `${base}/findings/${encodeURIComponent(finding)}/decision`,
        body: { decision: "overridden", rationale: "Never led 12." },
      },
    ]);
    expect(answer.structuredContent).toMatchObject({
      outcomes: [{ finding_id: finding, recorded: true, error: null }],
      review: { approvable: true, counts: { resolved: 1 } },
    });
    await client.close();
  });

  it("asks for the reason before calling when a rejection has none", async () => {
    const { client, requests } = await connect(ok);
    const answer = await client.callTool({
      name: "decide_findings",
      arguments: {
        run_id: "run_fixture_01",
        decisions: [{ finding_id: finding, decision: "reject" }],
      },
    });
    expect(answer.isError).toBe(true);
    expect(requests).toEqual([]);
    await client.close();
  });

  it("stops at a closed review and says which decisions were not recorded", async () => {
    const { client } = await connect((url) =>
      url.endsWith("/review")
        ? ok()
        : new Response(
            JSON.stringify({ error: { code: "review_closed", message: "The review is closed." } }),
            { status: 409, headers: { "content-type": "application/json" } },
          ),
    );
    const answer = await client.callTool({
      name: "decide_findings",
      arguments: {
        run_id: "run_fixture_01",
        decisions: [
          { finding_id: finding, decision: "accept" },
          { finding_id: `${finding}x`, decision: "defer" },
        ],
      },
    });
    expect(answer.structuredContent).toMatchObject({
      outcomes: [{ finding_id: finding, recorded: false, error: "The review is closed." }],
    });
    await client.close();
  });

  it("edits a block and says the critic has not reviewed it", async () => {
    const { client, requests } = await connect(ok);
    const answer = await client.callTool({
      name: "edit_draft_block",
      arguments: { run_id: "run_fixture_01", block_id: "b1", text: "A fictional edited line." },
    });
    expect(requests).toEqual([
      { url: `${base}/edits/b1`, body: { text: "A fictional edited line." } },
    ]);
    expect((answer.structuredContent as { note: string }).note).toContain(
      "critic has not reviewed",
    );
    await client.close();
  });
});
