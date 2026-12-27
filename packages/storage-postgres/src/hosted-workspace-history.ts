import type { WorkspaceHistoryStorage } from "@draft-loop/storage";
import type { PostgresTenantStorage } from "./postgres-storage.js";

/**
 * One tenant's Postgres storage as a workspace history for the application driver. The storage is
 * shared by every call, so closing the history leaves it open.
 */
export function hostedWorkspaceHistory(storage: PostgresTenantStorage): WorkspaceHistoryStorage {
  return { ...storage, close: async () => undefined };
}
