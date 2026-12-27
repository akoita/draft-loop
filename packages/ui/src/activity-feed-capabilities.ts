/**
 * Reading the workspace activity feed (#3560). A host without it shows no activity notices.
 */
import type { ReadWorkspaceActivity } from "./activity-notices.js";

export interface ActivityFeedCapabilities {
  readonly read: ReadWorkspaceActivity;
}
