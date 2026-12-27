import type { ApiClient } from "@draft-loop/client-core/api-client";
import type { RunTraceCapabilities } from "@draft-loop/ui/native";

import type { HostCall } from "./host-call.js";

/** A run's trace (#2693) over `/runs/{runId}/trace`, in the shared screens' shape. */
export function createRunTrace(client: ApiClient, call: HostCall): RunTraceCapabilities {
  return {
    getRunTrace: (workspaceId, runId) =>
      call("run.trace", async () => {
        const { spans } = await client.call("GET /v1/workspaces/{workspaceId}/runs/{runId}/trace", {
          path: { workspaceId, runId },
        });
        return spans.map((span) => ({
          spanId: span.span_id,
          parentSpanId: span.parent_span_id,
          name: span.name,
          startedAt: span.started_at,
          endedAt: span.ended_at,
          status: span.status,
          attributes: span.attributes,
        }));
      }),
  };
}
