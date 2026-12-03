import { z } from "zod";

import { applicationPlanReviewSchema, applicationPlanSchema } from "./application-plan.js";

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
});

export type RunRecordFinding = z.infer<typeof runRecordFindingSchema>;
export type RunRecordRound = z.infer<typeof runRecordRoundSchema>;
export type RunRecord = z.infer<typeof runRecordSchema>;
