import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { WorkJournalApiError, type WorkspaceApiCall } from "./client.js";
import {
  createFindingsReportApi,
  type FindingsReportApi,
  registerFindingsReportTool,
} from "./findings-report.js";
import { runCardToolMeta } from "./run-card.js";

/**
 * The agent channel's read tool for a run's review (#3406): the draft under review, its findings
 * and why approval is blocked, so an assistant can explain where a run stands instead of only
 * sending the candidate to Redakloop. It needs the `review:read` scope, which no token or
 * connection gets unless the candidate adds it. Deciding findings, editing and approving stay
 * with the candidate in Redakloop.
 */

export type ReviewFindingFilter = "needs-action" | "all";

export interface AgentReviewFinding {
  readonly finding_id: string;
  readonly severity: string;
  readonly blocking: boolean;
  readonly category: string;
  readonly code: string;
  readonly decision: string;
  readonly message: string;
  readonly requirement: string | null;
  readonly section_id: string | null;
}

export interface AgentReview {
  readonly run_id: string;
  readonly state: string;
  readonly round: number;
  readonly approval: string;
  readonly approvable: boolean;
  readonly blocked_because: readonly string[];
  readonly counts: {
    readonly findings: number;
    readonly blocking_open: number;
    readonly warnings_open: number;
    readonly resolved: number;
  };
  readonly findings: readonly AgentReviewFinding[];
  readonly readiness: {
    readonly ready: boolean;
    readonly status: string;
    readonly failing: readonly {
      readonly dimension: string;
      readonly score: number;
      readonly threshold: number;
    }[];
  } | null;
  readonly candidate_direction: string | null;
  /** Credits for one more round when the run's limits leave none; null when none is on offer. */
  readonly extra_round: { readonly credits: number } | null;
  readonly draft: {
    readonly version: number;
    readonly sections: readonly {
      readonly section_id: string;
      readonly title: string;
      readonly blocks: readonly {
        readonly block_id: string;
        readonly text: string;
        readonly edited: boolean;
      }[];
    }[];
  } | null;
  readonly next_step: string;
}

export interface ReviewApi extends Partial<FindingsReportApi> {
  review(
    runId: string,
    options: { readonly findings: ReviewFindingFilter; readonly includeDraft: boolean },
  ): Promise<AgentReview>;
}

/** The parts of `GET /runs/:runId/review` the tool reads (`RunReview` in the API's OpenAPI). */
export interface RunReviewBody {
  readonly run: {
    readonly runId: string;
    readonly state: string;
    readonly round: number;
    readonly approval: string;
  };
  readonly draft: {
    readonly version: number;
    readonly sections: readonly {
      readonly id: string;
      readonly title: string;
      readonly blocks: readonly {
        readonly id: string;
        readonly text: string;
        readonly edited: boolean;
      }[];
    }[];
  } | null;
  readonly findings: readonly {
    readonly id: string;
    readonly code: string;
    readonly category: string;
    readonly severity: string;
    readonly message: string;
    readonly decision: string;
    readonly sectionId?: string;
    readonly requirement?: { readonly id: string; readonly text?: string };
  }[];
  readonly readiness: {
    readonly status: string;
    readonly ready: boolean;
    readonly scores: readonly {
      readonly dimension: string;
      readonly score: number;
      readonly threshold: number;
      readonly meets: boolean;
    }[];
  } | null;
  readonly approvalCheck: {
    readonly applicationReady: boolean;
    readonly blockers: readonly string[];
  } | null;
  readonly candidateDirection: string | null;
  readonly extraRound?: { readonly credits: number } | null;
}

type Finding = RunReviewBody["findings"][number];

/**
 * A blocking finding the candidate has not settled: still pending or deferred, or accepted,
 * which only asks the next round to fix it. The API refuses approval over one, as the web does.
 */
function blocksApproval(finding: Finding): boolean {
  return (
    finding.severity === "error" &&
    (finding.decision === "pending" ||
      finding.decision === "deferred" ||
      finding.decision === "accepted")
  );
}

/** A finding still waiting for the candidate's decision. */
function needsAction(finding: Finding): boolean {
  return finding.decision === "pending" || finding.decision === "deferred";
}

const awaitingApproval = (body: RunReviewBody) => body.run.state === "awaiting-approval";

/** Plain reasons approval is blocked now, in the order the candidate would settle them. */
function blockedBecause(body: RunReviewBody): string[] {
  if (!awaitingApproval(body)) {
    return [`The run is ${body.run.state.replaceAll("-", " ")}, not waiting for approval.`];
  }
  const reasons: string[] = [];
  const open = body.findings.filter(blocksApproval);
  if (open.length > 0) {
    reasons.push(
      open.length === 1
        ? "1 blocking finding is not settled: reject it, or mark it as known with a reason."
        : `${open.length} blocking findings are not settled: reject each one, or mark it as known with a reason.`,
    );
  }
  for (const blocker of body.approvalCheck?.blockers ?? []) {
    reasons.push(`Final CV checks: ${blocker}`);
  }
  if (body.approvalCheck === null && body.readiness !== null && !body.readiness.ready) {
    reasons.push(
      "The final CV checks do not pass yet; approving past them needs a recorded reason.",
    );
  }
  return reasons;
}

export function reviewOf(
  body: RunReviewBody,
  options: { readonly findings: ReviewFindingFilter; readonly includeDraft: boolean },
): AgentReview {
  const blocked = blockedBecause(body);
  const findings = body.findings
    .filter((finding) => options.findings === "all" || needsAction(finding))
    .map((finding) => ({
      finding_id: finding.id,
      severity: finding.severity,
      blocking: blocksApproval(finding),
      category: finding.category,
      code: finding.code,
      decision: finding.decision,
      message: finding.message,
      requirement: finding.requirement?.text ?? null,
      section_id: finding.sectionId ?? null,
    }))
    // Blocking findings first, so a truncated reading still shows what stops approval.
    .sort((a, b) => Number(b.blocking) - Number(a.blocking));
  return {
    run_id: body.run.runId,
    state: body.run.state,
    round: body.run.round,
    approval: body.run.approval,
    approvable: awaitingApproval(body) && blocked.length === 0,
    blocked_because: blocked,
    counts: {
      findings: body.findings.length,
      blocking_open: body.findings.filter(blocksApproval).length,
      warnings_open: body.findings.filter(
        (finding) => finding.severity !== "error" && needsAction(finding),
      ).length,
      resolved: body.findings.filter((finding) => !needsAction(finding)).length,
    },
    findings,
    readiness:
      body.readiness === null
        ? null
        : {
            ready: body.readiness.ready,
            status: body.readiness.status,
            failing: body.readiness.scores
              .filter((score) => !score.meets)
              .map(({ dimension, score, threshold }) => ({ dimension, score, threshold })),
          },
    candidate_direction: body.candidateDirection,
    extra_round: body.extraRound ?? null,
    draft:
      !options.includeDraft || body.draft === null
        ? null
        : {
            version: body.draft.version,
            sections: body.draft.sections.map((section) => ({
              section_id: section.id,
              title: section.title,
              blocks: section.blocks.map((block) => ({
                block_id: block.id,
                text: block.text,
                edited: block.edited,
              })),
            })),
          },
    next_step: awaitingApproval(body)
      ? "The candidate decides the findings and approves the draft in Redakloop."
      : "Nothing waits for the candidate on this run yet; follow it with get_run_status.",
  };
}

const idPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;

export function createReviewApi(call: WorkspaceApiCall): ReviewApi {
  return {
    // The findings report (#3424) reads under the same review:read scope.
    ...createFindingsReportApi(call),
    review: async (runId, options) => {
      if (!idPattern.test(runId)) {
        throw new WorkJournalApiError("invalid_id", "That is not a Redakloop run id.", ["run_id"]);
      }
      const body = (await call(`/runs/${encodeURIComponent(runId)}/review`, {
        method: "GET",
      })) as RunReviewBody;
      return reviewOf(body, options);
    },
  };
}

export const getReviewDescription =
  "Read where one CV run's review stands: whether the candidate can approve it now and, if not, why in plain words; each finding with its severity, whether it blocks approval, its decision and message; the readiness scores that fail; what one more round would cost in credits when the run's limits leave none (extra_round); and, unless include_draft is false, the draft under review as sections and blocks with their ids. Findings default to those still needing the candidate's decision, blocking first; pass findings: all for every one. Use it to explain a run waiting for approval and to help the candidate decide. Deciding findings, editing and approving stay with the candidate in Redakloop. Needs the review:read scope.";

const reviewOutputSchema = z.object({
  run_id: z.string(),
  state: z.string(),
  round: z.number().int(),
  approval: z.string(),
  approvable: z.boolean(),
  blocked_because: z.array(z.string()),
  counts: z.object({
    findings: z.number().int(),
    blocking_open: z.number().int(),
    warnings_open: z.number().int(),
    resolved: z.number().int(),
  }),
  findings: z.array(
    z.object({
      finding_id: z.string(),
      severity: z.string(),
      blocking: z.boolean(),
      category: z.string(),
      code: z.string(),
      decision: z.string(),
      message: z.string(),
      requirement: z.string().nullable(),
      section_id: z.string().nullable(),
    }),
  ),
  readiness: z
    .object({
      ready: z.boolean(),
      status: z.string(),
      failing: z.array(
        z.object({ dimension: z.string(), score: z.number(), threshold: z.number() }),
      ),
    })
    .nullable(),
  candidate_direction: z.string().nullable(),
  extra_round: z.object({ credits: z.number().int() }).nullable(),
  draft: z
    .object({
      version: z.number().int(),
      sections: z.array(
        z.object({
          section_id: z.string(),
          title: z.string(),
          blocks: z.array(
            z.object({ block_id: z.string(), text: z.string(), edited: z.boolean() }),
          ),
        }),
      ),
    })
    .nullable(),
  next_step: z.string(),
});

type Failure = (error: unknown) => {
  isError: boolean;
  content: { type: "text"; text: string }[];
};

/** Registers the review read tool on the server. */
export function registerReviewTools(server: McpServer, api: ReviewApi, failure: Failure): void {
  const { findingsReport } = api;
  if (findingsReport !== undefined) {
    registerFindingsReportTool(server, { findingsReport }, failure);
  }
  server.registerTool(
    "get_review",
    {
      title: "Read a run's review",
      description: getReviewDescription,
      inputSchema: z.object({
        run_id: z.string().min(1).max(128),
        findings: z
          .enum(["needs-action", "all"])
          .optional()
          .describe(
            "needs-action (default): findings still waiting for a decision; all: every one.",
          ),
        include_draft: z
          .boolean()
          .optional()
          .describe("Include the draft under review; true by default."),
      }),
      outputSchema: reviewOutputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: runCardToolMeta,
    },
    async ({ run_id, findings, include_draft }) => {
      try {
        const review = await api.review(run_id, {
          findings: findings ?? "needs-action",
          includeDraft: include_draft ?? true,
        });
        const structured = JSON.parse(JSON.stringify(review)) as Record<string, unknown>;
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
