/**
 * Reading the workspace activity feed (#3560), built from the capability port only when the host
 * offers the command. A host without it shows no activity notices.
 */
import type { ReadWorkspaceActivity } from "./activity-notices.js";
import type { BridgeResult, CapabilityPort } from "./bridge.js";

export interface ActivityFeedCapabilities {
  readonly read: ReadWorkspaceActivity;
}

export function createActivityFeedCapabilities(
  port: CapabilityPort,
  unwrap: <Value>(result: BridgeResult<Value>) => Value,
): ActivityFeedCapabilities | undefined {
  if (!port.hasCapability("workspace.activity")) return undefined;
  return {
    read: async (workspaceId, after) =>
      unwrap(await port.execute({ type: "workspace.activity", input: { workspaceId, after } })),
  };
}
