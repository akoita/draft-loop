import type { ApiClient } from "@draft-loop/client-core/api-client";
import type { FactUsageCapabilities } from "@draft-loop/ui/native";

import type { HostCall } from "./host-call.js";

/** The usage levels (#2259) over `/fact-usage`. */
export function createFactUsage(client: ApiClient, call: HostCall): FactUsageCapabilities {
  return {
    getFactUsage: (workspaceId) =>
      call("fact-usage.get", async () => {
        const { usage } = await client.call("GET /v1/workspaces/{workspaceId}/fact-usage", {
          path: { workspaceId },
        });
        return usage;
      }),
    setFactUsage: (workspaceId, change) =>
      call("fact-usage.set", async () => {
        const { usage } = await client.call("PUT /v1/workspaces/{workspaceId}/fact-usage", {
          path: { workspaceId },
          body: change,
        });
        return usage;
      }),
  };
}
