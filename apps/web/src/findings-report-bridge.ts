import type { ApiClient } from "@draft-loop/client-core/api-client";
import type { BridgeCommand } from "@draft-loop/ui/bridge";
import { takenOutClaims } from "@draft-loop/ui/taken-out-contract";

import type { DownloadFile } from "./review-actions.js";

/** The findings report command the hosted service serves (#3423). */
export const hostedFindingsReportCapabilities = ["run.findings-report", "run.taken-out"] as const;

type FindingsReportCommandType = (typeof hostedFindingsReportCapabilities)[number];
export type FindingsReportCommand = Extract<BridgeCommand, { type: FindingsReportCommandType }>;

export function isFindingsReportCommand(command: BridgeCommand): command is FindingsReportCommand {
  return (hostedFindingsReportCapabilities as readonly string[]).includes(command.type);
}

const extensions = { markdown: "md", csv: "csv", json: "json", zip: "zip" } as const;

/** Fetches the run's findings report from the API and saves it as a file. */
export function createFindingsReportAnswers(client: ApiClient, download: DownloadFile) {
  return async (command: FindingsReportCommand): Promise<unknown> => {
    if (command.type === "run.taken-out") {
      // The simple path's "Taken out" list (#3620): read from the JSON report, kept in memory.
      const { workspaceId, runId } = command.input;
      const report: unknown = await client.call(
        "GET /v1/workspaces/{workspaceId}/runs/{runId}/findings-report",
        { path: { workspaceId, runId }, query: { format: "json" } },
      );
      return { runId, claims: takenOutClaims(report) };
    }
    const { workspaceId, runId, format } = command.input;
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
    download(file, `${format === "zip" ? "analysis" : "findings"}-${runId}.${extensions[format]}`);
    return { runId, format };
  };
}
