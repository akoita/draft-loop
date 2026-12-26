import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { WorkJournalApiError, type WorkspaceApiCall } from "./client.js";

/**
 * The agent channel's run actions (#3412): another round with the candidate's direction, a
 * pause, a resume or a stop, each only when the candidate asked. They need the `review:decide`
 * scope; a revision reserves a run's cost limit against the agent's monthly spend cap. Approving
 * stays with the candidate in Redakloop.
 */

export type RunAction = "revision" | "pause" | "resume" | "stop" | "return-to-checked";

export interface AgentRunAction {
  readonly run_id: string;
  readonly state: string;
  readonly round: number;
  readonly next_step: string;
}

export interface RevisionOptions {
  readonly direction?: string | undefined;
  /** Buys the round on offer past the run's limits, for the credits get_review names. */
  readonly extraRound?: boolean | undefined;
}

export interface RunActionsApi {
  act(runId: string, action: RunAction, options?: RevisionOptions): Promise<AgentRunAction>;
}

interface RunBody {
  readonly runId: string;
  readonly state: string;
  readonly round: number;
}

const runIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;

const nextSteps: Readonly<Record<RunAction, string>> = {
  revision: "A new round is queued; follow it with get_run_status.",
  pause: "The run is paused; resume_run continues it.",
  resume: "The run continues from its current step; follow it with get_run_status.",
  stop: "The run is stopped for good; its last draft can still be read.",
  "return-to-checked":
    "The run waits for approval on its last checked version; read it with get_review. Approving stays with the candidate in Redakloop.",
};

/** One key per run, action and round, so a retried call never asks for two rounds. */
const idempotencyKey = (runId: string, action: RunAction | "extra-round", round: number) =>
  `agent-${action}-${round}-${runId}`.slice(0, 128);

export function createRunActionsApi(call: WorkspaceApiCall): RunActionsApi {
  return {
    act: async (runId, action, options = {}) => {
      const extraRound = action === "revision" && options.extraRound === true;
      if (!runIdPattern.test(runId)) {
        throw new WorkJournalApiError("invalid_id", "That is not a Redakloop run id.", ["run_id"]);
      }
      const path = `/runs/${encodeURIComponent(runId)}`;
      const queued = action === "revision" || action === "resume";
      const current = queued ? ((await call(path, { method: "GET" })) as RunBody) : undefined;
      const body = (await call(`${path}/${action}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(current === undefined
            ? {}
            : {
                "idempotency-key": idempotencyKey(
                  runId,
                  extraRound ? "extra-round" : action,
                  current.round,
                ),
              }),
        },
        body: JSON.stringify(
          action === "revision"
            ? {
                ...(options.direction === undefined
                  ? {}
                  : { candidateDirection: options.direction }),
                ...(extraRound ? { extraRound: true } : {}),
              }
            : {},
        ),
      })) as RunBody;
      return {
        run_id: body.runId,
        state: body.state,
        round: body.round,
        next_step: nextSteps[action],
      };
    },
  };
}

export const requestRevisionDescription =
  "Ask for another round on a run waiting for approval, only when the candidate asked: the author revises the draft for the findings the candidate accepted, with their optional direction in a sentence or two. It reserves a run's cost limit against your monthly spend cap. The run's round limit applies. When none is left and get_review shows extra_round, one more round costs that many of the candidate's credits: tell them the price, and set extra_round only once they agreed to it. Needs the review:decide scope.";
export const pauseRunDescription =
  "Pause a run that is drafting, reviewing or revising, only when the candidate asked; a step already running finishes. Needs the review:decide scope.";
export const resumeRunDescription =
  "Resume a run the candidate paused, only when they asked; a worker continues it from its current step. Needs the review:decide scope.";
export const stopRunDescription =
  "Stop a run for good, only when the candidate asked in so many words; confirm with them first, since a stopped run never resumes. Its last draft stays readable. Needs the review:decide scope.";

export const returnToCheckedVersionDescription =
  "Bring back a run's last checked version, only when the candidate asked: for a run waiting for approval on a version the critic never checked, stopped by a provider error, or stopped by the candidate. The run then waits for approval on that version; nothing runs or is spent. Needs the review:decide scope.";

const outputSchema = z.object({
  run_id: z.string(),
  state: z.string(),
  round: z.number().int(),
  next_step: z.string(),
});

type Failure = (error: unknown) => {
  isError: boolean;
  content: { type: "text"; text: string }[];
};

/** Registers the run action tools on the server. */
export function registerRunActionTools(
  server: McpServer,
  api: RunActionsApi,
  failure: Failure,
): void {
  const respond = async (run: () => Promise<AgentRunAction>) => {
    try {
      const structured = { ...(await run()) };
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured) }],
      };
    } catch (error) {
      return failure(error);
    }
  };
  const runId = z.string().min(1).max(128);
  const annotations = (destructive: boolean) => ({
    readOnlyHint: false,
    destructiveHint: destructive,
    idempotentHint: true,
    openWorldHint: false,
  });

  server.registerTool(
    "request_revision",
    {
      title: "Ask for another round",
      description: requestRevisionDescription,
      inputSchema: z.object({
        run_id: runId,
        direction: z
          .string()
          .trim()
          .min(1)
          .max(1_000)
          .optional()
          .describe("The candidate's short direction for the author, never new career facts."),
        extra_round: z
          .boolean()
          .optional()
          .describe(
            "True buys one round past the run's limits with the candidate's credits; only after they agreed to the price.",
          ),
      }),
      outputSchema,
      annotations: annotations(false),
    },
    ({ run_id, direction, extra_round }) =>
      respond(() => api.act(run_id, "revision", { direction, extraRound: extra_round })),
  );
  server.registerTool(
    "pause_run",
    {
      title: "Pause a run",
      description: pauseRunDescription,
      inputSchema: z.object({ run_id: runId }),
      outputSchema,
      annotations: annotations(false),
    },
    ({ run_id }) => respond(() => api.act(run_id, "pause")),
  );
  server.registerTool(
    "resume_run",
    {
      title: "Resume a run",
      description: resumeRunDescription,
      inputSchema: z.object({ run_id: runId }),
      outputSchema,
      annotations: annotations(false),
    },
    ({ run_id }) => respond(() => api.act(run_id, "resume")),
  );
  server.registerTool(
    "stop_run",
    {
      title: "Stop a run for good",
      description: stopRunDescription,
      inputSchema: z.object({ run_id: runId }),
      outputSchema,
      annotations: annotations(true),
    },
    ({ run_id }) => respond(() => api.act(run_id, "stop")),
  );
  server.registerTool(
    "return_to_checked_version",
    {
      title: "Go back to the last checked version",
      description: returnToCheckedVersionDescription,
      inputSchema: z.object({ run_id: runId }),
      outputSchema,
      annotations: annotations(false),
    },
    ({ run_id }) => respond(() => api.act(run_id, "return-to-checked")),
  );
}
