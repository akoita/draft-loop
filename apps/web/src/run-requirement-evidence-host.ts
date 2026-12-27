import { type ApiClient, ApiRequestError } from "@draft-loop/client-core/api-client";
import type { RunRequirementEvidenceCapabilities } from "@draft-loop/ui/native";

import type { HostCall } from "./host-call.js";

/**
 * A run's requirement evidence (#3011) over `/runs/{runId}/requirement-evidence`. The route answers
 * 404 for a run that recorded no map, which the screen shows as no section rather than an error.
 */
export function createRunRequirementEvidence(
  client: ApiClient,
  call: HostCall,
): RunRequirementEvidenceCapabilities {
  return {
    getRunRequirementEvidence: (workspaceId, runId) =>
      call("run.requirement-evidence", async () => {
        try {
          return await client.call(
            "GET /v1/workspaces/{workspaceId}/runs/{runId}/requirement-evidence",
            { path: { workspaceId, runId } },
          );
        } catch (error) {
          if (error instanceof ApiRequestError && error.status === 404) return null;
          throw error;
        }
      }),
  };
}
