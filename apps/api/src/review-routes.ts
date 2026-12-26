import type { ApplicationService, RunReview } from "@draft-loop/application";
import {
  maximumCandidateDirectionCharacters,
  type RunSnapshot,
  RunTransitionError,
} from "@draft-loop/orchestrator";
import { executingRunStates } from "@draft-loop/review-state";
import type { FactSuggestionStore } from "@draft-loop/storage/fact-suggestions";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { agentDecisionActor, createAgentDecisionLimit } from "./agent-decision-limit.js";
import { apiError, apiErrorSchema, RunQueueUnavailableError } from "./errors.js";
import type { ExtraRounds, OfferedExtraRound } from "./extra-rounds.js";
import type { IdempotencyStore } from "./idempotency.js";
import { type ModelCallSwitch, refuseModelCallsPaused } from "./model-call-switch.js";
import {
  editedReviewBlocks,
  fileApprovalEditSuggestions,
} from "./review-edit-suggestion-filing.js";
import { runView, runViewSchema } from "./views.js";

export interface ReviewRoutesOptions {
  readonly service: ApplicationService;
  readonly workspaceRoot: (workspaceId: string) => string;
  readonly idempotency: IdempotencyStore;
  /** Hands a run with work to do to the workers; safe to repeat, as for a begun run. */
  readonly enqueueRun: (workspaceId: string, runId: string) => Promise<void>;
  /** Where approval edits that change a profile fact file suggestions (#3167). */
  readonly factSuggestions?: FactSuggestionStore;
  /** How many review decisions one agent records an hour (#3410); 200 by default. */
  readonly agentDecisionsPerHour?: number;
  /**
   * The global model call switch. Resume reads it itself: a budget-exhausted run resumes while
   * paused, since it only moves to approval and calls no model (#3639).
   */
  readonly modelCallSwitch?: ModelCallSwitch;
  /** Sells one more round past the run's limits (#3649); absent where nothing is metered. */
  readonly extraRounds?: ExtraRounds;
}

const identifierSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u, "must be a safe identifier");
const runParams = z.strictObject({ workspaceId: identifierSchema, runId: identifierSchema });
const findingParams = runParams.extend({
  findingId: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u, "must be a finding id from the review"),
});
const blockParams = runParams.extend({ blockId: identifierSchema });

const findingDecisionSchema = z.enum(["pending", "accepted", "rejected", "deferred", "overridden"]);

/** A rationale and an edited block are short, like the desktop's review fields. */
const maximumRationaleCharacters = 2_000;
const maximumBlockCharacters = 4_000;

const findingDecisionBody = z.strictObject({
  decision: findingDecisionSchema,
  rationale: z.string().trim().min(1).max(maximumRationaleCharacters).optional(),
});

/** The most decisions one batch records; a review has far fewer findings in practice. */
const maximumBatchDecisions = 200;

const findingDecisionsBody = z.strictObject({
  decisions: z
    .array(
      z.strictObject({
        findingId: findingParams.shape.findingId,
        decision: findingDecisionSchema,
        rationale: z.string().trim().min(1).max(maximumRationaleCharacters).optional(),
      }),
    )
    .min(1)
    .max(maximumBatchDecisions),
});

/** The orchestrator's limit for a reason to approve past failing final CV checks. */
const maximumReadinessOverrideCharacters = 500;

const approveBody = z.strictObject({
  readinessOverrideRationale: z
    .string()
    .trim()
    .min(1)
    .max(maximumReadinessOverrideCharacters)
    .optional()
    .describe("Required only when the final CV checks fail; recorded with the approval."),
});

const setAsideBody = z.strictObject({
  aside: z
    .boolean()
    .describe("True leaves the run as it is; false takes that back so its choices show again."),
});

const revisionBody = z.strictObject({
  candidateDirection: z
    .string()
    .trim()
    .min(1)
    .max(maximumCandidateDirectionCharacters)
    .optional()
    .describe("The owner's short direction for the next round's author, never career evidence."),
  extraRound: z
    .literal(true)
    .optional()
    .describe(
      "Buys one round past the run's limits, for the credits the review's `extraRound` names.",
    ),
});

const idempotencyHeaders = z.object({
  "idempotency-key": z
    .string()
    .regex(/^[A-Za-z0-9._:-]{8,128}$/u, "must be 8 to 128 safe characters"),
});

const blockEditBody = z.strictObject({
  text: z.string().trim().min(1).max(maximumBlockCharacters),
});

const reviewDraftSchema = z
  .object({
    id: z.string(),
    version: z.number().int(),
    createdAt: z.string(),
    sections: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        kind: z.string(),
        blocks: z.array(
          z.object({
            id: z.string(),
            type: z.string(),
            text: z.string().describe("The candidate's latest edit when edited, else the draft's."),
            edited: z.boolean(),
            claimIds: z.array(z.string()),
            added: z
              .object({
                additionId: z.string(),
                afterBlockId: z.string().optional(),
                profileId: z.string().optional(),
                entryId: z.string().optional(),
              })
              .optional()
              .describe(
                "Present on a line the owner added in the review; afterBlockId while it is not approved yet.",
              ),
          }),
        ),
      }),
    ),
    claims: z.array(
      z.object({
        id: z.string(),
        text: z.string(),
        status: z.string(),
        substantive: z.boolean(),
        evidence: z.array(
          z.object({ sourcePath: z.string(), locator: z.string().optional(), excerpt: z.string() }),
        ),
      }),
    ),
  })
  .meta({ id: "ReviewDraft" });

const reviewFindingSchema = z
  .object({
    id: z.string().describe("The id a finding decision names; scoped to the reviewed draft."),
    code: z.string(),
    category: z.string(),
    severity: z.string(),
    message: z.string(),
    decision: findingDecisionSchema,
    claimId: z.string().optional(),
    sectionId: z.string().optional(),
    requirement: z.object({ id: z.string(), text: z.string().optional() }).optional(),
  })
  .meta({ id: "ReviewFinding" });

export const runReviewSchema = z
  .object({
    run: runViewSchema,
    draft: reviewDraftSchema.nullable().describe("Null until the author has drafted."),
    findings: z.array(reviewFindingSchema),
    independentReview: z
      .object({
        authorLineage: z.string(),
        criticLineage: z.string(),
        lineagesDistinct: z.boolean(),
        required: z.boolean(),
        overrideRationale: z.string().optional(),
      })
      .nullable(),
    readiness: z
      .object({
        status: z.string(),
        ready: z.boolean(),
        stopReason: z.string(),
        scores: z.array(
          z.object({
            dimension: z.string(),
            score: z.number(),
            threshold: z.number(),
            meets: z.boolean(),
          }),
        ),
      })
      .nullable()
      .describe("The latest round's readiness evaluation; null before the first critique."),
    approvalCheck: z
      .object({ applicationReady: z.boolean(), blockers: z.array(z.string()) })
      .nullable()
      .describe("What the last approval attempt found; approving past blockers needs a rationale."),
    candidateDirection: z.string().nullable(),
    extraRound: z
      .object({ credits: z.number().int() })
      .nullable()
      .optional()
      .describe(
        "What one more round costs when the run's limits leave no room for a revision; null when none is on offer.",
      ),
  })
  .meta({ id: "RunReview" });

export function runReviewView(
  review: RunReview,
  /** The round on offer, or null for none; left out where a route does not price one. */
  extraRound?: OfferedExtraRound | null,
): z.infer<typeof runReviewSchema> {
  const { snapshot, ...rest } = review;
  // The review's arrays are readonly; the response schema still checks every field it sends.
  return {
    run: runView(snapshot),
    ...rest,
    ...(extraRound === undefined ? {} : { extraRound }),
  } as z.infer<typeof runReviewSchema>;
}

/**
 * A blocking finding the person has not settled: still pending or deferred, or accepted, which
 * only asks the next round to fix it. The desktop refuses approval over one; so does the API.
 */
function blocksApproval(finding: RunReview["findings"][number]): boolean {
  return (
    finding.severity === "error" &&
    (finding.decision === "pending" ||
      finding.decision === "deferred" ||
      finding.decision === "accepted")
  );
}

const notFound = (what: string) => apiError("not_found", `No such ${what}.`);
const errorResponses = { 400: apiErrorSchema, 404: apiErrorSchema, 422: apiErrorSchema };
const actionResponses = { 200: runViewSchema, 409: apiErrorSchema, ...errorResponses };
const queuedActionResponses = { ...actionResponses, 503: apiErrorSchema };
const decisionResponses = {
  200: runReviewSchema,
  409: apiErrorSchema,
  429: apiErrorSchema,
  ...errorResponses,
};

/**
 * The review of a hosted run (ADR 0011, D9): what the person reads before deciding findings and
 * approving. The service builds the review; these routes only address the run and project it.
 */
export function registerReviewRoutes(parent: FastifyInstance, options: ReviewRoutesOptions): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  const { service, workspaceRoot, idempotency, enqueueRun, factSuggestions } = options;
  const agentDecisions = createAgentDecisionLimit(
    options.agentDecisionsPerHour === undefined ? {} : { perHour: options.agentDecisionsPerHour },
  );

  /**
   * Runs a state change once per Idempotency-Key, then queues the run. Queueing stays outside the
   * replay cache, as for a begun run: a retry queues a run whose first request could not.
   */
  const changeThenQueue = async (
    workspaceId: string,
    runId: string,
    action: string,
    key: string,
    body: unknown,
    change: () => Promise<RunSnapshot>,
  ) => {
    const snapshot = await idempotency.once(
      `runs:${workspaceId}:${runId}:${action}`,
      key,
      body,
      change,
    );
    try {
      await enqueueRun(workspaceId, snapshot.runId);
    } catch (error) {
      throw new RunQueueUnavailableError({ cause: error });
    }
    return runView(snapshot);
  };

  app.get(
    "/v1/workspaces/:workspaceId/runs/:runId/review",
    {
      schema: {
        summary: "Read a run's review: the draft, its findings and its readiness",
        params: runParams,
        response: { 200: runReviewSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const review = await service.readRunReview?.({
        root: workspaceRoot(request.params.workspaceId),
        runId: request.params.runId,
      });
      if (review === undefined) return reply.code(404).send(notFound("run"));
      const extraRound = await options.extraRounds?.offer(request.caller, review.snapshot);
      return runReviewView(review, extraRound ?? null);
    },
  );

  /** The review after a decision, so a client redraws from what was saved. */
  const reviewAfter = async (
    caller: FastifyRequest["caller"],
    workspaceId: string,
    runId: string,
  ) => {
    const review = await service.readRunReview?.({ root: workspaceRoot(workspaceId), runId });
    if (review === undefined) throw new Error("The decided run's review could not be read.");
    const extraRound = await options.extraRounds?.offer(caller, review.snapshot);
    return runReviewView(review, extraRound ?? null);
  };

  app.put(
    "/v1/workspaces/:workspaceId/runs/:runId/findings/:findingId/decision",
    {
      schema: {
        summary: "Decide a finding of the run's current draft",
        description:
          "Records the owner's decision on one finding, by the id the review gives it. Only a run awaiting approval takes decisions (409 review_closed otherwise); the latest decision for a finding wins.",
        params: findingParams,
        body: findingDecisionBody,
        response: decisionResponses,
      },
    },
    async (request, reply) => {
      const { workspaceId, runId, findingId } = request.params;
      if (!agentDecisions.admit(request, reply)) return reply;
      const actor = agentDecisionActor(request);
      await service.recordReviewDecision({
        root: workspaceRoot(workspaceId),
        runId,
        kind: "finding",
        targetId: findingId,
        decision: request.body.decision,
        ...(request.body.rationale === undefined ? {} : { rationale: request.body.rationale }),
        ...(actor === undefined ? {} : { actor }),
      });
      const review = await reviewAfter(request.caller, workspaceId, runId);
      const finding = review.findings.find((candidate) => candidate.id === findingId);
      // A content-free signal for the quality sweep (#2915): codes and the decision, never text.
      request.log.info(
        {
          event: "finding_decided",
          runId,
          findingCode: finding?.code,
          category: finding?.category,
          findingSeverity: finding?.severity,
          decision: request.body.decision,
          byAgent: actor !== undefined,
        },
        "finding decided",
      );
      return review;
    },
  );

  app.put(
    "/v1/workspaces/:workspaceId/runs/:runId/findings/decisions",
    {
      schema: {
        summary: "Decide many findings of the run's current draft at once",
        description:
          "Records the owner's decisions on several findings in order, as the single decision route does, then answers the review once (#3680). Only a run awaiting approval takes decisions (409 review_closed otherwise); a refused decision stops the batch, and the ones before it stay recorded.",
        params: runParams,
        body: findingDecisionsBody,
        response: decisionResponses,
      },
    },
    async (request) => {
      const { workspaceId, runId } = request.params;
      const started = Date.now();
      for (const { findingId, decision, rationale } of request.body.decisions) {
        await service.recordReviewDecision({
          root: workspaceRoot(workspaceId),
          runId,
          kind: "finding",
          targetId: findingId,
          decision,
          ...(rationale === undefined ? {} : { rationale }),
        });
      }
      const recordedMs = Date.now() - started;
      const review = await reviewAfter(request.caller, workspaceId, runId);
      // Content-free timing for the batch (#3680): how long recording took against the rebuild.
      request.log.info(
        {
          event: "findings_decided",
          runId,
          count: request.body.decisions.length,
          recordedMs,
          reviewMs: Date.now() - started - recordedMs,
        },
        "findings decided",
      );
      return review;
    },
  );

  app.put(
    "/v1/workspaces/:workspaceId/runs/:runId/edits/:blockId",
    {
      schema: {
        summary: "Edit a block of the run's current draft",
        description:
          "Records the owner's replacement text for one block. The review shows the latest edit in place of the draft's text. Only a run awaiting approval takes edits (409 review_closed otherwise).",
        params: blockParams,
        body: blockEditBody,
        response: decisionResponses,
      },
    },
    async (request, reply) => {
      const { workspaceId, runId, blockId } = request.params;
      if (!agentDecisions.admit(request, reply)) return reply;
      const actor = agentDecisionActor(request);
      await service.recordReviewDecision({
        root: workspaceRoot(workspaceId),
        runId,
        kind: "edit",
        targetId: blockId,
        replacementText: request.body.text,
        ...(actor === undefined ? {} : { actor }),
      });
      return reviewAfter(request.caller, workspaceId, runId);
    },
  );

  app.post(
    "/v1/workspaces/:workspaceId/runs/:runId/approve",
    {
      schema: {
        summary: "Approve the run's current draft",
        description:
          "Approves a run awaiting approval after its independent critic review. The approved draft carries the block edits recorded against it, and the final CV checks run on that edited version. A blocking finding still pending, deferred or merely accepted answers 409 findings_unresolved, as on the desktop. When the final CV checks fail, it answers 409 readiness_blocked and the review's approvalCheck lists the blockers; approving past them needs readinessOverrideRationale. When the edited version fails them, it answers 409 edits_readiness_blocked and saves nothing.",
        params: runParams,
        body: approveBody,
        response: actionResponses,
      },
    },
    async (request, reply) => {
      const { workspaceId, runId } = request.params;
      const review = await service.readRunReview?.({ root: workspaceRoot(workspaceId), runId });
      if (review?.findings.some(blocksApproval) === true) {
        return reply
          .code(409)
          .send(
            apiError(
              "findings_unresolved",
              "Resolve, reject, or override blocking findings before approval.",
            ),
          );
      }
      const rationale = request.body.readinessOverrideRationale;
      const snapshot = await service.lifecycle({
        root: workspaceRoot(request.params.workspaceId),
        runId: request.params.runId,
        action: "approve",
        ...(rationale === undefined ? {} : { readinessOverrideRationale: rationale }),
      });
      if (factSuggestions !== undefined && snapshot.approval === "approved") {
        await fileApprovalEditSuggestions({
          service,
          store: factSuggestions,
          root: workspaceRoot(workspaceId),
          workspaceId,
          runId,
          round: snapshot.round,
          blocks: editedReviewBlocks(review),
          log: request.log,
        });
      }
      return runView(snapshot);
    },
  );

  app.post(
    "/v1/workspaces/:workspaceId/runs/:runId/stop",
    {
      schema: {
        summary: "Stop the run for good",
        description:
          "Stops a run that is not finished; a stopped run is never resumed. Stopping it again answers the stopped run.",
        params: runParams,
        response: actionResponses,
      },
    },
    async (request) => {
      const snapshot = await service.lifecycle({
        root: workspaceRoot(request.params.workspaceId),
        runId: request.params.runId,
        action: "stop",
      });
      return runView(snapshot);
    },
  );

  app.post(
    "/v1/workspaces/:workspaceId/runs/:runId/return-to-checked",
    {
      schema: {
        summary: "Go back to the run's last checked version",
        description:
          "Makes the newest version a critique finished on the run's draft again: for a run awaiting approval on an unchecked version, a run stopped by a provider error, or a run the owner stopped. The run then waits for approval on that version. No model is called and nothing is spent, so it works while model calls are paused. A run whose current version is already checked, or that has no checked version, answers 409 run_state_conflict.",
        params: runParams,
        response: actionResponses,
      },
    },
    async (request) =>
      runView(
        await service.lifecycle({
          root: workspaceRoot(request.params.workspaceId),
          runId: request.params.runId,
          action: "return-to-checked",
        }),
      ),
  );

  app.post(
    "/v1/workspaces/:workspaceId/runs/:runId/set-aside",
    {
      schema: {
        summary: "Leave an ended run as it is, or take that back",
        description:
          "Marks a run that ended before approval (stopped, out of budget, failed, or waiting for approval) as set aside, so every screen shows it left as it is, or clears the mark. Nothing runs and nothing is spent. Any other run answers 409 run_state_conflict.",
        params: runParams,
        body: setAsideBody,
        response: actionResponses,
      },
    },
    async (request) =>
      runView(
        await service.lifecycle({
          root: workspaceRoot(request.params.workspaceId),
          runId: request.params.runId,
          action: request.body.aside ? "set-aside" : "take-back",
        }),
      ),
  );

  app.post(
    "/v1/workspaces/:workspaceId/runs/:runId/revision",
    {
      schema: {
        summary: "Ask for another round; a worker drafts it",
        description:
          "Moves a run awaiting approval to revising, with the owner's optional direction for the author, then queues it. The API runs no model call. The round and budget limits apply (409 run_state_conflict). In sign-in mode `extraRound` buys one round past them when the review offers it: its credits are held before the run changes, spent once the critic has checked the new version, and returned when the round ends without that; 402 credits_insufficient, 429 run_cap_reached and 503 spend_pool_exhausted refuse it as they refuse a run start. A retry with the same Idempotency-Key answers the same run and queues it again if needed. In sign-in mode the candidate record needs a current provider transmission consent naming every provider the workspace's models use (409 transmission_consent_required).",
        params: runParams,
        headers: idempotencyHeaders,
        body: revisionBody,
        response: { ...queuedActionResponses, 402: apiErrorSchema, 429: apiErrorSchema },
      },
    },
    async (request) => {
      const { workspaceId, runId } = request.params;
      const direction = request.body.candidateDirection;
      return changeThenQueue(
        workspaceId,
        runId,
        "revision",
        request.headers["idempotency-key"],
        request.body,
        async () => {
          const root = workspaceRoot(workspaceId);
          const revise = (reservationId?: string) =>
            service.lifecycle({
              root,
              runId,
              action: "revision",
              ...(direction === undefined ? {} : { candidateDirection: direction }),
              ...(reservationId === undefined ? {} : { extraRound: { reservationId } }),
            });
          if (request.body.extraRound === undefined) return revise();
          if (options.extraRounds === undefined) {
            throw new RunTransitionError("One more round is not on offer for this run.");
          }
          // Inside the key's one execution, so a replay never holds credits again.
          const run = await service.status({ root, runId });
          return options.extraRounds.buy(request.caller, run, request.log, revise);
        },
      );
    },
  );

  app.post(
    "/v1/workspaces/:workspaceId/runs/:runId/pause",
    {
      schema: {
        summary: "Pause an active run",
        description:
          "Pauses a run that is drafting, reviewing or revising. A step already running finishes, and the worker leaves the run until the owner resumes it.",
        params: runParams,
        response: actionResponses,
      },
    },
    async (request) =>
      runView(
        await service.lifecycle({
          root: workspaceRoot(request.params.workspaceId),
          runId: request.params.runId,
          action: "pause",
        }),
      ),
  );

  app.post(
    "/v1/workspaces/:workspaceId/runs/:runId/resume",
    {
      schema: {
        summary: "Resume a paused or interrupted run; a worker continues it",
        description:
          "Lifts the owner's pause without running a step, then queues the run so a worker continues from its current step. A run that is drafting, reviewing or revising is queued again as it is, which restarts one whose job was lost; the queue holds one job per run. A run that used its budget is queued to move to approval with no model call, so it resumes even while model calls are paused (503 model_calls_paused for any other run). A retry with the same Idempotency-Key answers the same run and queues it again if needed. In sign-in mode the candidate record needs a current provider transmission consent naming every provider the workspace's models use (409 transmission_consent_required).",
        params: runParams,
        headers: idempotencyHeaders,
        response: queuedActionResponses,
      },
    },
    async (request, reply) => {
      const { workspaceId, runId } = request.params;
      if (options.modelCallSwitch !== undefined && (await options.modelCallSwitch())) {
        const run = await service.status({ root: workspaceRoot(workspaceId), runId });
        if (run?.state !== "budget-exhausted") {
          return refuseModelCallsPaused(reply, request.log, "run");
        }
      }
      return changeThenQueue(
        workspaceId,
        runId,
        "resume",
        request.headers["idempotency-key"],
        {},
        async () => {
          const root = workspaceRoot(workspaceId);
          // A run left drafting, reviewing or revising with no job, because the request that
          // moved it died before queueing it, has no pause to lift: it is queued again as it is.
          // The queue holds one job per run, so a run a worker still works on is not run twice.
          const current = await service.status({ root, runId });
          if (current !== undefined && executingRunStates.has(current.state)) return current;
          if (service.releasePause === undefined)
            throw new Error("The hosted service cannot release a paused run.");
          return service.releasePause({ root, runId });
        },
      );
    },
  );
}
