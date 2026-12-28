/**
 * Reading the workspace activity feed (#3560).
 */
import type { ReadWorkspaceActivity } from "./activity-notices.js";

export interface ActivityFeedCapabilities {
  readonly read: ReadWorkspaceActivity;
}
