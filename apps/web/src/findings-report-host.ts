import type { ApiClient } from "@draft-loop/client-core/api-client";
import type { FindingsReportCapabilities } from "@draft-loop/ui/native";
import { takenOutClaims } from "@draft-loop/ui/taken-out-contract";

import type { HostCall } from "./host-call.js";
import type { DownloadFile } from "./review-actions.js";

const extensions = { markdown: "md", csv: "csv", json: "json", zip: "zip" } as const;

/** A run's findings report (#3423): saved as a file, or read for what the simple path took out. */
export function createFindingsReport(
  client: ApiClient,
  call: HostCall,
  download: DownloadFile,
): FindingsReportCapabilities {
  return {
    download: (workspaceId, runId, format) =>
      call("run.findings-report", async () => {
        const body: unknown =
          format === "zip"
            ? await client.call("GET /v1/workspaces/{workspaceId}/runs/{runId}/analysis", {
                path: { workspaceId, runId },
              })
            : await client.call("GET /v1/workspaces/{workspaceId}/runs/{runId}/findings-report", {
                path: { workspaceId, runId },
                query: { format },
              });
        // JSON comes back parsed; Markdown and CSV come back as the file the API wrote.
        const file =
          body instanceof Blob
            ? body
            : new Blob([`${JSON.stringify(body, null, 2)}\n`], { type: "application/json" });
        download(
          file,
          `${format === "zip" ? "analysis" : "findings"}-${runId}.${extensions[format]}`,
        );
      }),
    // The simple path's "Taken out" list (#3620): read from the JSON report, kept in memory.
    takenOut: (workspaceId, runId) =>
      call("run.taken-out", async () => {
        const report = await client.call(
          "GET /v1/workspaces/{workspaceId}/runs/{runId}/findings-report",
          { path: { workspaceId, runId }, query: { format: "json" } },
        );
        return { runId, claims: typeof report === "string" ? [] : takenOutClaims(report) };
      }),
  };
}
