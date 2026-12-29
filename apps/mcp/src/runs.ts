import { randomUUID } from "node:crypto";
import type { AssistantCv } from "@draft-loop/schemas/assistant-cv";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { WorkJournalApiError, type WorkspaceApiCall } from "./client.js";

/**
 * The agent channel's run tools (#2600): price a CV run and start one on an application's
 * reviewed brief, within the agent token's monthly spend cap (`runs:start`, #2599). Approving
 * the draft, deciding findings and choosing the models stay with the candidate in Redakloop.
 */

export interface AgentSpend {
  readonly monthly_cap_usd: number;
  readonly spent_this_month_usd: number;
  readonly remaining_usd: number;
  /** What one run reserves against the cap: the workspace's per-run cost limit. */
  readonly run_reserves_usd: number;
}

export interface AgentRunEstimate {
  readonly credits: number;
  readonly max_rounds: number;
  readonly author_tier: string;
  readonly critic_tier: string;
  readonly spend: AgentSpend | null;
  /** Whether what remains of the cap covers one more run. */
  readonly within_cap: boolean;
  /**
   * A recorded evaluation in which the chosen writer scored below the recall bar, to pass on to
   * the candidate; null when there is none. A recorded result, not a prediction.
   */
  readonly writer_recall_note: string | null;
  /** Whether the cost limit probably leaves room for a revision; null when unknown. */
  readonly revision_likely: boolean | null;
  /** Said when the career profile is behind the candidate's documents; null when it is not. */
  readonly career_profile_note: string | null;
}

export interface AgentStartedRun {
  /** The start's operation id: send it again to retry this start without starting a second run. */
  readonly operation_id: string;
  readonly application_id: string;
  readonly run_id: string;
  readonly state: string;
  readonly brief_id: string;
  readonly brief_version: number;
  readonly next_step: string;
}

export interface RunsApi {
  estimate(applicationId?: string): Promise<AgentRunEstimate>;
  /** With `submittedCv`, the run reviews that CV once and writes none (#4385). */
  start(
    applicationId: string,
    operationId?: string,
    submittedCv?: { readonly material_id: string; readonly cv: AssistantCv },
  ): Promise<AgentStartedRun>;
}

interface EstimateBody {
  readonly credits: number;
  readonly maxRounds: number;
  readonly authorTier: string;
  readonly criticTier: string;
  readonly forecast?: { readonly revisionLikely: boolean };
  readonly careerProfile?: {
    readonly version: number;
    readonly used: boolean;
    readonly newSourceCount: number;
    readonly changedSourceCount: number;
    readonly removedSourceCount: number;
  };
  readonly writerRecall?: {
    readonly authorModelId: string;
    readonly criticModelId: string;
    readonly rounds: number;
    readonly date: string;
    readonly recalled: number;
    readonly total: number;
    readonly recallPercent: number;
    readonly barPercent: number;
    readonly differs: readonly ("critic" | "rounds")[];
    readonly alternativeAuthorModelIds: readonly string[];
  };
  readonly agentSpend?: {
    readonly monthlyCapUsd: number;
    readonly spentThisMonthUsd: number;
    readonly remainingUsd: number;
    readonly runReservesUsd: number;
  };
}

interface ApplicationBody {
  readonly id: string;
  readonly briefs: readonly {
    readonly briefId: string;
    readonly latestVersion: number;
    readonly status: string;
    readonly createdAt: string;
  }[];
}

const idPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/u;

export function pathId(id: string): string {
  if (!idPattern.test(id)) {
    throw new WorkJournalApiError("invalid_id", "That is not a Redakloop application id.", [
      "application_id",
    ]);
  }
  return encodeURIComponent(id);
}

/** What the API accepts as an Idempotency-Key, so a client's operation id passes unchanged. */
export const operationIdPattern = /^[A-Za-z0-9._:-]{8,128}$/u;

/**
 * A retried start (#3790): the operation id is the API's Idempotency-Key, so a retry of a start
 * whose answer was lost returns the first run and reserves nothing more. A key reused for another
 * application or brief is refused, and a start still running elsewhere is retried shortly.
 */
function replayFinal(error: unknown): never {
  if (error instanceof WorkJournalApiError && error.code === "idempotency_conflict") {
    throw new WorkJournalApiError(
      "operation_changed",
      "This operation_id already started a run for another application or job requirements version. Retry only with the same application; a new start, when the candidate asks for one, takes a new operation_id.",
      ["operation_id"],
      false,
    );
  }
  if (error instanceof WorkJournalApiError && error.code === "idempotency_in_progress") {
    throw new WorkJournalApiError(error.code, error.message, error.fields, true);
  }
  return capFinal(error);
}

/** A spent cap waits for next month, not a moment: the agent tells the candidate instead. */
function capFinal(error: unknown): never {
  if (error instanceof WorkJournalApiError && error.code === "agent_spend_cap_reached") {
    throw new WorkJournalApiError(error.code, error.message, error.fields, false);
  }
  throw error;
}

/** The recorded evaluation in one English note, as the screens word it. */
export function writerRecallNoteText(recall: EstimateBody["writerRecall"]): string | null {
  if (recall === undefined) return null;
  const rounds = `${recall.rounds} ${recall.rounds === 1 ? "round" : "rounds"}`;
  const differs = recall.differs
    .map((difference) => (difference === "critic" ? "critic" : "number of rounds"))
    .join(" and ");
  return [
    `In a recorded evaluation on ${recall.date}, a CV written by ${recall.authorModelId} (critic ${recall.criticModelId}, ${rounds}) stated ${recall.recalled} of ${recall.total} reference accomplishments (${recall.recallPercent}%). The bar is ${recall.barPercent}%.`,
    ...(differs === "" ? [] : [`This run uses a different ${differs}, so its result may differ.`]),
    ...(recall.alternativeAuthorModelIds.length === 0
      ? []
      : [
          `A recorded evaluation met the bar with this writer: ${recall.alternativeAuthorModelIds.join(", ")}.`,
        ]),
    "This is a recorded result, not a prediction; it blocks nothing.",
  ].join(" ");
}

/** What the candidate should hear about their profile before the run; it blocks nothing. */
function careerProfileNote(profile: EstimateBody["careerProfile"]): string | null {
  if (profile === undefined) return null;
  if (!profile.used)
    return `Career profile version ${profile.version} was built from documents that are no longer selected, so the run will not use it.`;
  const changed = profile.newSourceCount + profile.changedSourceCount + profile.removedSourceCount;
  return changed === 0
    ? null
    : `The candidate's documents changed since career profile version ${profile.version} was reviewed (${profile.newSourceCount} new, ${profile.changedSourceCount} updated, ${profile.removedSourceCount} removed). The run reads the documents as they are now, but the profile lacks their new facts until the candidate updates and reviews it in Redakloop.`;
}

export function createRunsApi(call: WorkspaceApiCall): RunsApi {
  return {
    estimate: async (applicationId) => {
      const query = applicationId === undefined ? "" : `?applicationId=${pathId(applicationId)}`;
      const body = (await call(`/runs/estimate${query}`, { method: "GET" })) as EstimateBody;
      const spend = body.agentSpend;
      return {
        credits: body.credits,
        max_rounds: body.maxRounds,
        author_tier: body.authorTier,
        critic_tier: body.criticTier,
        spend:
          spend === undefined
            ? null
            : {
                monthly_cap_usd: spend.monthlyCapUsd,
                spent_this_month_usd: spend.spentThisMonthUsd,
                remaining_usd: spend.remainingUsd,
                run_reserves_usd: spend.runReservesUsd,
              },
        within_cap: spend !== undefined && spend.remainingUsd >= spend.runReservesUsd,
        writer_recall_note: writerRecallNoteText(body.writerRecall),
        revision_likely: body.forecast?.revisionLikely ?? null,
        career_profile_note: careerProfileNote(body.careerProfile),
      };
    },
    start: async (applicationId, operationId, submittedCv) => {
      if (operationId !== undefined && !operationIdPattern.test(operationId)) {
        throw new WorkJournalApiError(
          "invalid_operation_id",
          "operation_id must be 8 to 128 letters, digits, dots, underscores, colons or hyphens.",
          ["operation_id"],
        );
      }
      const operation = operationId ?? randomUUID();
      const application = (await call(`/applications/${pathId(applicationId)}`, {
        method: "GET",
      })) as ApplicationBody;
      // The newest brief the candidate reviewed, as Redakloop's own start button picks it.
      const brief = application.briefs
        .filter(({ status }) => status === "reviewed")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (brief === undefined) {
        throw new WorkJournalApiError(
          "brief_not_reviewed",
          "The candidate has not reviewed this job's requirements yet; they review them in Redakloop before a run can start.",
        );
      }
      const run = (await call("/runs", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": operation },
        body: JSON.stringify({
          applicationId: application.id,
          opportunityBrief: { briefId: brief.briefId, version: brief.latestVersion },
          ...(submittedCv === undefined ? {} : { submittedCv }),
        }),
      }).catch(replayFinal)) as { readonly runId: string; readonly state: string };
      return {
        operation_id: operation,
        application_id: application.id,
        run_id: run.runId,
        state: run.state,
        brief_id: brief.briefId,
        brief_version: brief.latestVersion,
        next_step:
          submittedCv === undefined
            ? "The run drafts and critiques the CV on its own; follow it with get_run_status. The candidate approves the draft and decides findings in Redakloop."
            : "The run reviews the CV once and rewrites nothing; follow it with get_run_status. The candidate reads, approves and exports it in Redakloop.",
      };
    },
  };
}

export const estimateRunDescription =
  "Price a CV run on the workspace's current settings before starting one: the credits it costs (a fixed price that never rises, returned when no draft comes out), its round limit, revision_likely (false when its cost limit probably pays for one draft and its check but no revision: tell the candidate, who can choose less expensive models or less evidence; null when unknown), what remains of this agent token's monthly spend cap with what one run reserves against it, and writer_recall_note when the chosen writer scored below the recall bar in a recorded evaluation (tell the candidate; it blocks nothing), and career_profile_note when their career profile is behind their documents (tell the candidate before starting; it blocks nothing). It starts nothing and costs nothing. Needs the runs:start scope.";

export const startCvRunDescription =
  "Start a CV run for one job application, on the job requirements the candidate reviewed, with the models they chose. It spends money: call estimate_run first, start a run only when the candidate asked for one, and never start the same run twice. It reserves the workspace's per-run cost limit against this token's monthly cap and is refused past it. The candidate approves the draft in Redakloop. Every start answers an operation_id: if a start's answer is lost, call again with the same application_id and that operation_id, which returns the run it started instead of starting another; a new run the candidate asks for takes no operation_id or a new one. Needs the runs:start scope.";

type Failure = (error: unknown) => {
  isError: boolean;
  content: { type: "text"; text: string }[];
};

function answer<T extends Record<string, unknown>>(structured: T) {
  return {
    structuredContent: structured,
    content: [{ type: "text" as const, text: JSON.stringify(structured) }],
  };
}

const applicationId = z.string().min(1).max(192);

const spendSchema = z.object({
  monthly_cap_usd: z.number(),
  spent_this_month_usd: z.number(),
  remaining_usd: z.number(),
  run_reserves_usd: z.number(),
});

/** Registers the run tools on the server. */
export function registerRunTools(server: McpServer, api: RunsApi, failure: Failure): void {
  server.registerTool(
    "estimate_run",
    {
      title: "Price a CV run",
      description: estimateRunDescription,
      inputSchema: z.object({
        application_id: applicationId
          .optional()
          .describe("Price with this application's own models, if it has a pair."),
      }),
      outputSchema: z.object({
        credits: z.number(),
        max_rounds: z.number(),
        author_tier: z.string(),
        critic_tier: z.string(),
        spend: spendSchema.nullable(),
        within_cap: z.boolean(),
        writer_recall_note: z.string().nullable(),
        revision_likely: z.boolean().nullable(),
        career_profile_note: z.string().nullable(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ application_id }) => {
      try {
        return answer({ ...(await api.estimate(application_id)) });
      } catch (error) {
        return failure(error);
      }
    },
  );

  server.registerTool(
    "start_cv_run",
    {
      title: "Start a CV run",
      description: startCvRunDescription,
      inputSchema: z.object({
        application_id: applicationId,
        operation_id: z
          .string()
          .regex(operationIdPattern)
          .optional()
          .describe(
            "Only to retry a start whose answer was lost: the operation_id that start answered or that you chose for it. Omit it for a new run.",
          ),
      }),
      outputSchema: z.object({
        operation_id: z.string(),
        application_id: z.string(),
        run_id: z.string(),
        state: z.string(),
        brief_id: z.string(),
        brief_version: z.number(),
        next_step: z.string(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ application_id, operation_id }) => {
      try {
        return answer({ ...(await api.start(application_id, operation_id)) });
      } catch (error) {
        return failure(error);
      }
    },
  );
}
