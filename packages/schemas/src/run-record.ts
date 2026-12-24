import { z } from "zod";

import { applicationPlanReviewSchema, applicationPlanSchema } from "./application-plan.js";
import { cvSelectionSchema } from "./cv-selection.js";

/**
 * What a run recorded about how it worked, for the run's owner (#3391): the application plan it
 * followed, the findings of each round with the person's decisions, and the prompt versions of its
 * writer and critic. Read back from run history; nothing here is recorded for this read.
 */

export const runRecordFindingDecisions = [
  "pending",
  "accepted",
  "rejected",
  "deferred",
  "overridden",
] as const;

export const runRecordFindingSchema = z.strictObject({
  id: z.string(),
  code: z.string(),
  category: z.string(),
  severity: z.string(),
  message: z.string(),
  /** The person's latest decision on the finding in its round; `pending` without one. */
  decision: z.enum(runRecordFindingDecisions),
  requirementId: z.string().optional(),
  sectionId: z.string().optional(),
  claimId: z.string().optional(),
});

export const runRecordRoundSchema = z.strictObject({
  number: z.number().int().nonnegative(),
  state: z.string(),
  findings: z.array(runRecordFindingSchema),
});

const count = z.number().int().nonnegative();

/**
 * Content-free sizes of one writer call (#3418): how large the proposal was and what grounding
 * kept, so a short draft can be traced to the step that shrank it. Holds counts only.
 */
export const runRecordWriterCallSchema = z.strictObject({
  round: z.number().int().nonnegative(),
  step: z.enum(["author", "revision"]),
  status: z.string(),
  attempt: z.number().int().positive().optional(),
  /** How a revision was produced: `patch`, `full` or `patch-fallback`. */
  revisionMode: z.string().optional(),
  draftSizes: z
    .strictObject({
      proposedSections: count,
      proposedBlocks: count,
      keptSections: count,
      keptBlocks: count,
      removedBlocks: count,
      shortenedBlocks: count,
      omittedRequiredSections: count,
      revisedRejectedProposal: z.boolean(),
    })
    .optional(),
  /** Issue counts of a rejected response, with the rejected proposal's size. */
  diagnosticCounts: z.array(z.strictObject({ code: z.string(), count })).optional(),
});

/** Why a run has no CV selection (#3543). */
export const cvSelectionAbsences = [
  "no-profile",
  "no-requirements",
  "no-ledger",
  "stale-ledger",
  "storage-unavailable",
  "failed",
] as const;

/** The part of the selection step that failed (#4032). */
export const cvSelectionFailureSteps = ["reading", "grading", "choosing"] as const;

/** What failed, content-free: the step and the error's class name, never its message. */
export const cvSelectionFailureSchema = z.strictObject({
  step: z.enum(cvSelectionFailureSteps),
  error: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,79}$/u),
});
export type CvSelectionFailure = z.infer<typeof cvSelectionFailureSchema>;

/** The run's CV selection from its ledger, or why it has none (#3543, #3544). */
export const runCvSelectionRecordSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("selected"), selection: cvSelectionSchema }),
  z.strictObject({
    status: z.literal("none"),
    reason: z.enum(cvSelectionAbsences),
    failure: cvSelectionFailureSchema.optional(),
  }),
]);

const modelSettingsSchema = z.strictObject({
  modelId: z.string(),
  promptTemplateVersion: z.string(),
  profileId: z.string().optional(),
  profileVersion: z.number().int().optional(),
  effort: z.string().optional(),
  thinking: z.string().optional(),
  maxOutputTokens: count.optional(),
});

/**
 * A content-free fingerprint of what the run's model calls were given (#3827): a short hash per
 * part of the run's context, the model settings it was configured with, and each call's size.
 * Two runs with the same hash for a part were given the same content for it. Holds no material.
 */
export const runRecordInputFingerprintSchema = z.strictObject({
  /** Each part of the run's context by name, as twelve hex characters of its hash. */
  context: z.record(z.string(), z.string()),
  models: z.strictObject({ author: modelSettingsSchema, critic: modelSettingsSchema }),
  /** Every model call of the run in order. */
  calls: z.array(
    z.strictObject({
      round: z.number().int().nonnegative(),
      step: z.string(),
      status: z.string(),
      attempt: z.number().int().positive().optional(),
      inputTokens: count,
      outputTokens: count,
      cachedInputTokens: count.optional(),
      /** How many evidence chunks the call was sent, and the hash of where they came from. */
      evidenceChunks: count.optional(),
      evidence: z.string().optional(),
    }),
  ),
});

export const runRecordSchema = z.strictObject({
  runId: z.string(),
  /** The plan the draft followed; `null` for a run that did not plan. */
  applicationPlan: z
    .strictObject({
      plan: applicationPlanSchema,
      review: applicationPlanReviewSchema.nullable(),
      revised: z.boolean(),
    })
    .nullable(),
  rounds: z.array(runRecordRoundSchema),
  /** The prompt versions the run was configured with; `null` without a recorded context. */
  promptVersions: z.strictObject({ author: z.string(), critic: z.string() }).nullable(),
  /** Each writer call in order, with content-free sizes where the run recorded them. */
  writerCalls: z.array(runRecordWriterCallSchema),
  /** Absent when the run did not run the selection step. */
  cvSelection: runCvSelectionRecordSchema.optional(),
  /** Absent without a recorded context. */
  inputFingerprint: runRecordInputFingerprintSchema.optional(),
});

export type RunRecordFinding = z.infer<typeof runRecordFindingSchema>;
export type RunRecordRound = z.infer<typeof runRecordRoundSchema>;
export type RunRecordWriterCall = z.infer<typeof runRecordWriterCallSchema>;
export type RunRecordInputFingerprint = z.infer<typeof runRecordInputFingerprintSchema>;
export type RunRecord = z.infer<typeof runRecordSchema>;
export type RunCvSelectionRecord = z.infer<typeof runCvSelectionRecordSchema>;
export type CvSelectionAbsence = (typeof cvSelectionAbsences)[number];
