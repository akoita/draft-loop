import type { ApiClient } from "@draft-loop/client-core/api-client";
import type { ActivityFeedCapabilities } from "@draft-loop/ui/native";

import type { HostCall } from "./host-call.js";

/** The workspace's activity after a cursor (#3560), in the shared screens' shape. */
export function createActivityFeed(client: ApiClient, call: HostCall): ActivityFeedCapabilities {
  return {
    read: (workspaceId, after) =>
      call("workspace.activity", async () => {
        const body = await client.call("GET /v1/workspaces/{workspaceId}/activity", {
          path: { workspaceId },
          ...(after === null ? {} : { query: { after } }),
        });
        return {
          cursor: body.cursor,
          events: body.events.map((event) => ({
            sequence: event.sequence,
            kind: event.kind,
            actor:
              event.actor.kind === "agent"
                ? { kind: "agent", clientId: event.actor.client_id }
                : { kind: event.actor.kind },
            runId: event.run_id,
            applicationId: event.application_id,
            createdAt: event.created_at,
          })),
        };
      }),
  };
}
