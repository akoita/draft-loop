import type { ApiClient } from "@draft-loop/client-core/api-client";
import type { BridgeCommand } from "@draft-loop/ui/bridge";

/** The workspace activity command the hosted service serves (#3560). */
export const hostedActivityFeedCapabilities = ["workspace.activity"] as const;

type ActivityFeedCommandType = (typeof hostedActivityFeedCapabilities)[number];
export type ActivityFeedCommand = Extract<BridgeCommand, { type: ActivityFeedCommandType }>;

export function isActivityFeedCommand(command: BridgeCommand): command is ActivityFeedCommand {
  return (hostedActivityFeedCapabilities as readonly string[]).includes(command.type);
}

/** Reads the workspace's activity after a cursor from the API, in the screens' shape. */
export function createActivityFeedAnswers(client: ApiClient) {
  return async (command: ActivityFeedCommand): Promise<unknown> => {
    const { workspaceId, after } = command.input;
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
  };
}
