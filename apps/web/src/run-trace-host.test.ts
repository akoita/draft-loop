import { describe, expect, it } from "vitest";

import { hostOver } from "./host-test-support.js";
import { createRunTrace } from "./run-trace-host.js";

describe("run trace over HTTP", () => {
  it("reads a run's spans in the shared screens' shape", async () => {
    const { client, call, calls } = hostOver({
      "GET /v1/workspaces/{workspaceId}/runs/{runId}/trace": () => ({
        spans: [
          {
            span_id: "span-1",
            parent_span_id: null,
            name: "invoke_workflow",
            started_at: "2026-11-11T12:00:00.000Z",
            ended_at: null,
            status: null,
            attributes: { "draftloop.run.id": "run-1" },
          },
        ],
      }),
    });
    expect(await createRunTrace(client, call).getRunTrace("owner", "run-1")).toEqual([
      {
        spanId: "span-1",
        parentSpanId: null,
        name: "invoke_workflow",
        startedAt: "2026-11-11T12:00:00.000Z",
        endedAt: null,
        status: null,
        attributes: { "draftloop.run.id": "run-1" },
      },
    ]);
    expect(calls[0]?.input).toEqual({ path: { workspaceId: "owner", runId: "run-1" } });
  });
});
