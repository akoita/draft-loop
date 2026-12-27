import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";

import { createWorkJournalApi, createWorkspaceApiCall } from "./client.js";
import { createReviewApi, type RunReviewBody, reviewOf } from "./review.js";
import { createWorkJournalMcpServer } from "./server.js";

// A fictional run waiting for approval: one blocking finding open, one settled, one warning.
const base = "http://127.0.0.1:8080/v1/workspaces/owner";
const review: RunReviewBody = {
  run: { runId: "run_fixture_01", state: "awaiting-approval", round: 2, approval: "pending" },
  draft: {
    version: 2,
    sections: [
      {
        id: "summary",
        title: "Summary",
        blocks: [{ id: "b1", text: "A fictional summary line.", edited: false }],
      },
    ],
  },
  findings: [
    {
      id: "f-warning",
      code: "tone",
      category: "style",
      severity: "warning",
      message: "A fictional warning.",
      decision: "pending",
    },
    {
      id: "f-settled",
      code: "coverage",
      category: "coverage",
      severity: "error",
      message: "A fictional settled gap.",
      decision: "overridden",
    },
    {
      id: "f-open",
      code: "unsupported-claim",
      category: "evidence",
      severity: "error",
      message: "A fictional unsupported claim.",
      decision: "pending",
      sectionId: "summary",
      requirement: { id: "req-1", text: "A fictional requirement." },
    },
  ],
  readiness: {
    status: "blocked",
    ready: false,
    scores: [
      { dimension: "coverage", score: 0.5, threshold: 0.8, meets: false },
      { dimension: "evidence", score: 1, threshold: 0.9, meets: true },
    ],
  },
  approvalCheck: { applicationReady: false, blockers: ["Word-match coverage is below 80%."] },
  candidateDirection: null,
};

describe("reviewOf", () => {
  it("says why approval is blocked and lists open findings, blocking first", () => {
    const view = reviewOf(review, { findings: "needs-action", includeDraft: true });
    expect(view.approvable).toBe(false);
    expect(view.blocked_because).toEqual([
      "1 blocking finding is not settled: reject it, or mark it as known with a reason.",
      "Final CV checks: Word-match coverage is below 80%.",
    ]);
    expect(view.findings.map((finding) => finding.finding_id)).toEqual(["f-open", "f-warning"]);
    expect(view.findings[0]).toMatchObject({
      blocking: true,
      requirement: "A fictional requirement.",
      section_id: "summary",
    });
    expect(view.counts).toEqual({ findings: 3, blocking_open: 1, warnings_open: 1, resolved: 1 });
    expect(view.readiness?.failing).toEqual([
      { dimension: "coverage", score: 0.5, threshold: 0.8 },
    ]);
    expect(view.draft?.sections[0]?.blocks[0]?.block_id).toBe("b1");
  });

  it("lists every finding and leaves the draft out on request", () => {
    const view = reviewOf(review, { findings: "all", includeDraft: false });
    expect(view.findings).toHaveLength(3);
    expect(view.draft).toBeNull();
  });

  it("is approvable once nothing blocks", () => {
    const settled: RunReviewBody = {
      ...review,
      findings: review.findings.map((finding) => ({ ...finding, decision: "rejected" })),
      readiness: { status: "ready", ready: true, scores: [] },
      approvalCheck: null,
    };
    const view = reviewOf(settled, { findings: "needs-action", includeDraft: false });
    expect(view.approvable).toBe(true);
    expect(view.blocked_because).toEqual([]);
  });

  it("names the state of a run that is not waiting for approval", () => {
    const running: RunReviewBody = { ...review, run: { ...review.run, state: "running" } };
    const view = reviewOf(running, { findings: "needs-action", includeDraft: false });
    expect(view.approvable).toBe(false);
    expect(view.blocked_because).toEqual(["The run is running, not waiting for approval."]);
  });
});

describe("get_review", () => {
  async function connect(fetchReview: () => Response) {
    const requests: string[] = [];
    const config = {
      baseUrl: "http://127.0.0.1:8080",
      workspaceId: "owner",
      token: async () => "dlagent_fixture",
      fetch: (async (url: string, init: RequestInit) => {
        requests.push(`${init.method ?? "GET"} ${url}`);
        return url === `${base}/runs/run_fixture_01/review`
          ? fetchReview()
          : new Response("{}", { status: 404 });
      }) as typeof fetch,
    };
    const call = createWorkspaceApiCall(config);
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
      createReviewApi(call),
    );
    const client = new Client({ name: "test-host", version: "0.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    return { client, requests };
  }

  it("is read-only, names its scope and reads the run's review", async () => {
    const { client, requests } = await connect(
      () =>
        new Response(JSON.stringify(review), { headers: { "content-type": "application/json" } }),
    );
    const { tools } = await client.listTools();
    const tool = tools.find((each) => each.name === "get_review");
    expect(tool?.annotations?.readOnlyHint).toBe(true);
    expect(tool?.description).toContain("review:read");

    const answer = await client.callTool({
      name: "get_review",
      arguments: { run_id: "run_fixture_01", include_draft: false },
    });
    expect(answer.isError).toBeFalsy();
    expect(answer.structuredContent).toMatchObject({
      run_id: "run_fixture_01",
      approvable: false,
      draft: null,
    });
    expect(requests).toEqual([`GET ${base}/runs/run_fixture_01/review`]);
    await client.close();
  });

  it("refuses an id that is not a run id without calling the API", async () => {
    const { client, requests } = await connect(() => new Response("{}"));
    const answer = await client.callTool({
      name: "get_review",
      arguments: { run_id: "../settings" },
    });
    expect(answer.isError).toBe(true);
    expect(requests).toEqual([]);
    await client.close();
  });
});

/**
 * Every field the fixture gives the tool must exist in the API's `RunReview` response, so the
 * fixture cannot drift from the real body again (the tool once read `run.id`; the API sends
 * `run.runId`, and get_review failed its output schema on every run).
 */
describe("the review fixture matches the API's OpenAPI document", async () => {
  type Schema = {
    $ref?: string;
    type?: string;
    anyOf?: Schema[];
    properties?: Record<string, Schema>;
    items?: Schema;
  };
  // Loaded by address: this package depends on the API only over HTTP, never as a module.
  const api = (await import(
    new URL("../../api/src/openapi-document.ts", import.meta.url).href
  )) as { generateOpenApiDocument: () => Promise<string> };
  const document = JSON.parse(await api.generateOpenApiDocument()) as {
    components: { schemas: Record<string, Schema> };
  };

  const resolve = (schema: Schema): Schema => {
    if (schema.$ref !== undefined) {
      const name = schema.$ref.replace("#/components/schemas/", "");
      return resolve(document.components.schemas[name] ?? {});
    }
    const object = schema.anyOf?.find((option) => option.type !== "null");
    return object === undefined ? schema : resolve(object);
  };

  const unknownPaths = (value: unknown, schema: Schema, path: string): string[] => {
    const resolved = resolve(schema);
    if (Array.isArray(value)) {
      const items = resolved.items;
      return items === undefined
        ? []
        : value.flatMap((item, index) => unknownPaths(item, items, `${path}[${index}]`));
    }
    if (value === null || typeof value !== "object") return [];
    const properties = resolved.properties ?? {};
    return Object.entries(value).flatMap(([key, child]) => {
      const property = properties[key];
      return property === undefined
        ? [`${path}.${key}`]
        : unknownPaths(child, property, `${path}.${key}`);
    });
  };

  it("names only fields the API sends", () => {
    const schema = document.components.schemas.RunReview;
    expect(schema).toBeDefined();
    expect(unknownPaths(review, schema ?? {}, "review")).toEqual([]);
  });
});
