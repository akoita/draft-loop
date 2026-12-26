import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { WorkJournalApiError, type WorkspaceApiCall } from "./client.js";

/**
 * The agent channel's findings report (#3424): every round's findings with the candidate's
 * decisions, the coverage with evidence references and the changes between rounds, at any moment
 * of a run. It holds no draft text and no evidence excerpt. It needs the `review:read` scope, like
 * `get_review`; every decision stays with the candidate in Redakloop.
 */

export type AgentFindingsReportFormat = "json" | "markdown";

export interface FindingsReportApi {
  findingsReport(runId: string, format: AgentFindingsReportFormat): Promise<unknown>;
}

const idPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;

export function createFindingsReportApi(call: WorkspaceApiCall): FindingsReportApi {
  return {
    findingsReport: async (runId, format) => {
      if (!idPattern.test(runId)) {
        throw new WorkJournalApiError("invalid_id", "That is not a Redakloop run id.", ["run_id"]);
      }
      return call(
        `/runs/${encodeURIComponent(runId)}/findings-report?format=${format}`,
        { method: "GET" },
        format === "markdown" ? "text" : "json",
      );
    },
  };
}

export const getFindingsReportDescription =
  "Read one CV run's findings report at any moment of the run, to analyse what the critic found: every round's findings with severity, category, code, message, the candidate's decision and whether it is new or carried from the round before; a summary of the latest round, which counts covered requirements and responsibilities apart (relevance is scored on the requirements only); each job requirement's coverage with the sources and line ranges that support it; and how many findings each round no longer raises. A finding that is not raised again is not a verified correction: followUp says whether its text changed (text-changed), stands word for word (text-unchanged) or cannot be compared (not-raised). No draft text and no evidence excerpt. format json (default) returns the structured report; markdown returns a readable report with tables. Use get_review for the draft and what blocks approval. Needs the review:read scope.";

type Failure = (error: unknown) => {
  isError: boolean;
  content: { type: "text"; text: string }[];
};

/** Registers the findings report read tool on the server. */
export function registerFindingsReportTool(
  server: McpServer,
  api: FindingsReportApi,
  failure: Failure,
): void {
  server.registerTool(
    "get_findings_report",
    {
      title: "Read a run's findings report",
      description: getFindingsReportDescription,
      inputSchema: z.object({
        run_id: z.string().min(1).max(128),
        format: z
          .enum(["json", "markdown"])
          .optional()
          .describe("json (default): the structured report; markdown: readable tables."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ run_id, format }) => {
      try {
        const chosen = format ?? "json";
        const report = await api.findingsReport(run_id, chosen);
        if (chosen === "markdown") {
          return { content: [{ type: "text" as const, text: String(report) }] };
        }
        return { content: [{ type: "text" as const, text: JSON.stringify(report) }] };
      } catch (error) {
        return failure(error);
      }
    },
  );
}
