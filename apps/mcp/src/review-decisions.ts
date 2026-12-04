import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { WorkJournalApiError, type WorkspaceApiCall } from "./client.js";
import { type AgentReview, type RunReviewBody, reviewOf } from "./review.js";

/**
 * The agent channel's review decision tools (#3410, #3411): the candidate asks their assistant
 * to accept, reject, defer or mark findings as known gaps, or to replace a block of the draft,
 * and the assistant records it. Each decision is logged as the agent's, can be changed until
 * approval, and needs the `review:decide` scope, which no token or connection gets unless the
 * candidate adds it. Approving the draft stays with the candidate in Redakloop.
 */

/** The decisions an agent records, in the words a candidate uses. */
export const agentFindingDecisions = {
  accept: "accepted",
  reject: "rejected",
  defer: "deferred",
  known_gap: "overridden",
  reopen: "pending",
} as const;
export type AgentFindingDecision = keyof typeof agentFindingDecisions;

export interface FindingDecisionInput {
  readonly finding_id: string;
  readonly decision: AgentFindingDecision;
  readonly reason?: string | undefined;
}

export interface DecisionOutcome {
  readonly finding_id: string;
  readonly recorded: boolean;
  readonly error: string | null;
}

export interface ReviewDecisionsApi {
  decide(
    runId: string,
    decisions: readonly FindingDecisionInput[],
  ): Promise<{ readonly outcomes: readonly DecisionOutcome[]; readonly review: AgentReview }>;
  editBlock(runId: string, blockId: string, text: string): Promise<AgentReview>;
}

const runIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const findingIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u;

function checked(id: string, pattern: RegExp, what: string, field: string): string {
  if (!pattern.test(id)) {
    throw new WorkJournalApiError("invalid_id", `That is not a Redakloop ${what} id.`, [field]);
  }
  return encodeURIComponent(id);
}

const summary = (body: RunReviewBody) =>
  reviewOf(body, { findings: "needs-action", includeDraft: false });

export function createReviewDecisionsApi(call: WorkspaceApiCall): ReviewDecisionsApi {
  return {
    decide: async (runId, decisions) => {
      const run = checked(runId, runIdPattern, "run", "run_id");
      const outcomes: DecisionOutcome[] = [];
      let last: RunReviewBody | undefined;
      for (const entry of decisions) {
        try {
          const finding = checked(entry.finding_id, findingIdPattern, "finding", "finding_id");
          last = (await call(`/runs/${run}/findings/${finding}/decision`, {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              decision: agentFindingDecisions[entry.decision],
              ...(entry.reason === undefined ? {} : { rationale: entry.reason }),
            }),
          })) as RunReviewBody;
          outcomes.push({ finding_id: entry.finding_id, recorded: true, error: null });
        } catch (error) {
          // A closed review or a spent limit refuses the rest the same way: stop there.
          const code = error instanceof WorkJournalApiError ? error.code : "unknown";
          const message = error instanceof Error ? error.message : String(error);
          outcomes.push({ finding_id: entry.finding_id, recorded: false, error: message });
          if (code === "review_closed" || code === "rate_limited" || code === "not_signed_in") {
            break;
          }
        }
      }
      const body =
        last ?? ((await call(`/runs/${run}/review`, { method: "GET" })) as RunReviewBody);
      return { outcomes, review: summary(body) };
    },
    editBlock: async (runId, blockId, text) => {
      const run = checked(runId, runIdPattern, "run", "run_id");
      const block = checked(blockId, runIdPattern, "block", "block_id");
      return summary(
        (await call(`/runs/${run}/edits/${block}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text }),
        })) as RunReviewBody,
      );
    },
  };
}

export const decideFindingsDescription =
  "Record the candidate's own decisions on findings of a run waiting for approval, only when they asked for them: accept (asks the next round to fix it), reject (the finding is wrong), defer, known_gap (the evidence truly lacks it: approval may go ahead with that reason) or reopen. Give the finding_id from get_review. reject and known_gap need the candidate's reason, in their words. Before calling, tell the candidate exactly which findings you will decide and how. Each decision is recorded as yours and can be changed until approval; approving the draft stays with the candidate in Redakloop. Answers each decision's outcome and the review as it now stands. Needs the review:decide scope.";

export const editDraftBlockDescription =
  "Replace the text of one block of the draft waiting for approval, by the block_id get_review gives, only when the candidate asked for that change. Never add a claim the candidate's evidence does not support. The critic does not review the edit; it applies when the candidate approves, and the final CV checks run on the edited draft. Recorded as yours; the candidate can edit it again. Needs the review:decide scope.";

const reviewSummarySchema = z.object({
  run_id: z.string(),
  state: z.string(),
  approvable: z.boolean(),
  blocked_because: z.array(z.string()),
  counts: z.object({
    findings: z.number().int(),
    blocking_open: z.number().int(),
    warnings_open: z.number().int(),
    resolved: z.number().int(),
  }),
});

const summaryOf = (review: AgentReview) => ({
  run_id: review.run_id,
  state: review.state,
  approvable: review.approvable,
  blocked_because: [...review.blocked_because],
  counts: { ...review.counts },
});

type Failure = (error: unknown) => {
  isError: boolean;
  content: { type: "text"; text: string }[];
};

const writeAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/** Registers the review decision tools on the server. */
export function registerReviewDecisionTools(
  server: McpServer,
  api: ReviewDecisionsApi,
  failure: Failure,
): void {
  server.registerTool(
    "decide_findings",
    {
      title: "Decide findings for the candidate",
      description: decideFindingsDescription,
      inputSchema: z.object({
        run_id: z.string().min(1).max(128),
        decisions: z
          .array(
            z.object({
              finding_id: z.string().min(1).max(256),
              decision: z.enum(
                Object.keys(agentFindingDecisions) as [
                  AgentFindingDecision,
                  ...AgentFindingDecision[],
                ],
              ),
              reason: z
                .string()
                .trim()
                .min(1)
                .max(2_000)
                .optional()
                .describe("The candidate's reason; required for reject and known_gap."),
            }),
          )
          .min(1)
          .max(50),
      }),
      outputSchema: z.object({
        outcomes: z.array(
          z.object({ finding_id: z.string(), recorded: z.boolean(), error: z.string().nullable() }),
        ),
        review: reviewSummarySchema,
      }),
      annotations: writeAnnotations,
    },
    async ({ run_id, decisions }) => {
      try {
        for (const entry of decisions) {
          if ((entry.decision === "reject" || entry.decision === "known_gap") && !entry.reason) {
            throw new WorkJournalApiError(
              "reason_required",
              `Finding ${entry.finding_id}: ${entry.decision} needs the candidate's reason; ask them for it.`,
              ["reason"],
            );
          }
        }
        const { outcomes, review } = await api.decide(run_id, decisions);
        const structured = {
          outcomes: outcomes.map((each) => ({ ...each })),
          review: summaryOf(review),
        };
        return {
          structuredContent: structured,
          content: [{ type: "text" as const, text: JSON.stringify(structured) }],
        };
      } catch (error) {
        return failure(error);
      }
    },
  );

  server.registerTool(
    "edit_draft_block",
    {
      title: "Edit a block of the draft for the candidate",
      description: editDraftBlockDescription,
      inputSchema: z.object({
        run_id: z.string().min(1).max(128),
        block_id: z.string().min(1).max(128),
        text: z.string().trim().min(1).max(4_000),
      }),
      outputSchema: z.object({ review: reviewSummarySchema, note: z.string() }),
      annotations: writeAnnotations,
    },
    async ({ run_id, block_id, text }) => {
      try {
        const review = await api.editBlock(run_id, block_id, text);
        const structured = {
          review: summaryOf(review),
          note: "Saved as an edit; the critic has not reviewed it. It applies when the candidate approves.",
        };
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
