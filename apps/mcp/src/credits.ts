import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { WorkJournalApiError, type WorkspaceApiCall } from "./client.js";

/**
 * The agent channel's credit tool (#3407): the organisation's credit balance and, for one run,
 * what it cost, so an assistant answers "how many credits are left" in the chat. Buying credits
 * stays with the person in Redakloop: the tool lists no prices and no packs.
 */

export interface AgentCredits {
  /** Null where the server keeps no credits, as a self-hosted one does. */
  readonly balance: {
    readonly unlimited: boolean;
    readonly remaining: number | null;
    readonly allowance: number | null;
    readonly used: number;
    readonly reserved: number;
    readonly period_end: string | null;
    readonly low: boolean;
  } | null;
  readonly run: {
    readonly run_id: string;
    readonly estimated_usd: number;
    readonly calls: number;
    readonly unpriced_calls: number;
  } | null;
  readonly note: string;
}

export interface CreditsApi {
  credits(runId?: string): Promise<AgentCredits>;
}

interface CreditsBody {
  readonly unlimited: boolean;
  readonly remaining: number | null;
  readonly allowance: number | null;
  readonly used: number;
  readonly reserved: number;
  readonly periodEnd: string | null;
  readonly warning: boolean;
}

interface RunUsageBody {
  readonly runId: string;
  readonly estimatedUsd: number;
  readonly calls: number;
  readonly unpricedCalls: number;
}

const idPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;

const buyNote =
  "Credits are bought only in Redakloop, from the credits button at the top of any screen; never quote prices here.";

export function createCreditsApi(call: WorkspaceApiCall): CreditsApi {
  return {
    credits: async (runId) => {
      if (runId !== undefined && !idPattern.test(runId)) {
        throw new WorkJournalApiError("invalid_id", "That is not a Redakloop run id.", ["run_id"]);
      }
      let balance: AgentCredits["balance"] = null;
      try {
        const body = (await call("/credits", { method: "GET" })) as CreditsBody;
        balance = {
          unlimited: body.unlimited,
          remaining: body.remaining,
          allowance: body.allowance,
          used: body.used,
          reserved: body.reserved,
          period_end: body.periodEnd,
          low: body.warning,
        };
      } catch (error) {
        // A server without sign-in keeps no credits; any other refusal is the agent's to read.
        const keepsNone = ["not_found", "http_404", "plan_required"];
        if (!(error instanceof WorkJournalApiError && keepsNone.includes(error.code))) throw error;
      }
      const run =
        runId === undefined
          ? null
          : await (async () => {
              const usage = (await call(`/runs/${encodeURIComponent(runId)}/usage`, {
                method: "GET",
              })) as RunUsageBody;
              return {
                run_id: usage.runId,
                estimated_usd: usage.estimatedUsd,
                calls: usage.calls,
                unpriced_calls: usage.unpricedCalls,
              };
            })();
      return {
        balance,
        run,
        note: balance === null ? "This server keeps no credits." : buyNote,
      };
    },
  };
}

export const getCreditsDescription =
  "Read how many credits the candidate's organisation has left this period (null on a server that keeps none) and, given a run_id, what that run cost in US dollars of model calls. low is true once what is left, granted credits included, is at most the last 20% of the period's allowance. Buying credits stays with the candidate in Redakloop: never quote prices or plans. Needs the applications:read scope.";

type Failure = (error: unknown) => {
  isError: boolean;
  content: { type: "text"; text: string }[];
};

/** Registers the credit read tool on the server. */
export function registerCreditTools(server: McpServer, api: CreditsApi, failure: Failure): void {
  server.registerTool(
    "get_credits",
    {
      title: "Read credits left",
      description: getCreditsDescription,
      inputSchema: z.object({
        run_id: z.string().min(1).max(128).optional().describe("Also read what this run cost."),
      }),
      outputSchema: z.object({
        balance: z
          .object({
            unlimited: z.boolean(),
            remaining: z.number().int().nullable(),
            allowance: z.number().int().nullable(),
            used: z.number().int(),
            reserved: z.number().int(),
            period_end: z.string().nullable(),
            low: z.boolean(),
          })
          .nullable(),
        run: z
          .object({
            run_id: z.string(),
            estimated_usd: z.number(),
            calls: z.number().int(),
            unpriced_calls: z.number().int(),
          })
          .nullable(),
        note: z.string(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ run_id }) => {
      try {
        const structured = { ...(await api.credits(run_id)) };
        return {
          structuredContent: structured,
          content: [{ type: "text" as const, text: JSON.stringify(structured) }],
        };
      } catch (error) {
        return failure(error);
      }
    },
  );
}
