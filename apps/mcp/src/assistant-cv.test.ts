import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";

import { assistantCvOffered } from "./assistant-cv.js";
import { createDraftLoopMcpServer } from "./remote.js";

const base = "http://127.0.0.1:8080/v1/workspaces/owner";
const material_id = `cvm_${"0".repeat(32)}`;
const cv = {
  sections: [
    {
      title: "Experience",
      kind: "experience",
      lines: [{ type: "bullet", text: "Led a migration.", sources: ["E2"] }],
    },
  ],
};
const page = { material_id, page: 2, pages: 2, passages: [] };
const checked = { material_id, accepted: true, refused: [], questions: [], notes: [] };
const application = {
  id: "app-1",
  briefs: [{ briefId: "brief-1", latestVersion: 2, status: "reviewed", createdAt: "2026-12-29" }],
};
const answers: Record<string, unknown> = {
  [`GET ${base}/applications/app-1/cv-material?page=2`]: page,
  [`POST ${base}/applications/app-1/cv-check`]: checked,
  [`GET ${base}/applications/app-1`]: application,
  [`POST ${base}/runs`]: { runId: "run-1", state: "drafting" },
};

async function connect(assistantCv = true) {
  const requests: { line: string; key: string | undefined; body: unknown }[] = [];
  const server = createDraftLoopMcpServer(
    {
      baseUrl: "http://127.0.0.1:8080",
      workspaceId: "owner",
      token: async () => "dlagent_fixture",
      fetch: (async (url: string, init: RequestInit) => {
        const line = `${init.method ?? "GET"} ${url}`;
        requests.push({
          line,
          key: (init.headers as Record<string, string>)["idempotency-key"],
          body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
        });
        return new Response(JSON.stringify(answers[line] ?? {}), {
          status: line in answers ? 200 : 404,
          headers: { "content-type": "application/json" },
        });
      }) as typeof fetch,
    },
    { assistantCv },
  );
  const client = new Client({ name: "test-host", version: "0.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const callTool = async (name: string, input: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: input });
    const [first] = result.content as { text: string }[];
    return { result, value: JSON.parse(first?.text ?? "{}") };
  };
  return { client, callTool, requests };
}

const written = { application_id: "app-1", material_id, cv };

describe("the tools of a CV the assistant writes", () => {
  it("are offered only when the deployment turns them on", async () => {
    const { client } = await connect(false);
    const names = (await client.listTools()).tools.map(({ name }) => name);

    expect(names).not.toContain("get_cv_material");
    expect(names).not.toContain("submit_cv");
    expect(assistantCvOffered({})).toBe(false);
    expect(assistantCvOffered({ DRAFT_LOOP_ASSISTANT_CV: "on" })).toBe(true);
  });

  it("hands over a page once, as text", async () => {
    const { callTool } = await connect();
    const { result, value } = await callTool("get_cv_material", {
      application_id: "app-1",
      page: 2,
    });

    expect(value).toEqual(page);
    expect(result.structuredContent).toBeUndefined();
  });

  it("only checks a CV until the candidate asks to save it", async () => {
    const { callTool, requests } = await connect();

    expect((await callTool("submit_cv", written)).value).toEqual(checked);
    expect(requests.map(({ line }) => line)).toEqual([`POST ${base}/applications/app-1/cv-check`]);
    expect(requests[0]?.body).toEqual({ material_id, cv });
  });

  it("saves the CV as a run under the chosen operation id", async () => {
    const { callTool, requests } = await connect();
    const { value } = await callTool("submit_cv", {
      ...written,
      save: true,
      operation_id: "save-0001",
    });

    expect(value).toMatchObject({ operation_id: "save-0001", run_id: "run-1" });
    expect(requests.at(-1)).toEqual({
      line: `POST ${base}/runs`,
      key: "save-0001",
      body: {
        applicationId: "app-1",
        opportunityBrief: { briefId: "brief-1", version: 2 },
        submittedCv: { material_id, cv },
      },
    });
  });

  it("refuses an operation id on a check", async () => {
    const { callTool, requests } = await connect();
    const { result, value } = await callTool("submit_cv", {
      ...written,
      operation_id: "save-0001",
    });

    expect(result.isError).toBe(true);
    expect(value.error.code).toBe("invalid_request");
    expect(requests).toEqual([]);
  });
});
