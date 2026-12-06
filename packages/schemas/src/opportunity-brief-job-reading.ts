import { opportunityBriefMaximumCollectionEntries } from "@draft-loop/domain";
import { z } from "zod";

import {
  opportunityBriefExcerptSchema,
  opportunityBriefIdSchema,
  opportunityBriefSourceIdsSchema,
  opportunityBriefTextSchema,
} from "./opportunity-brief-fields.js";

/**
 * A job reading (#3487): how a brief understood the whole posting, not only its lists. Every
 * posting sentence gets one class; the role's mission, seniority, scope and domain are quoted
 * or marked as inferences; each requirement's priority keeps the quote that justifies it; and
 * implied expectations stay labelled as inferences, so they never count toward coverage.
 */

export const jobReadingSentenceClasses = [
  "responsibility",
  "must-have",
  "nice-to-have",
  "context",
  "not-a-requirement",
] as const;
export type JobReadingSentenceClass = (typeof jobReadingSentenceClasses)[number];

export const jobReadingSentenceSchema = z.strictObject({
  id: opportunityBriefIdSchema,
  sourceId: opportunityBriefIdSchema,
  /** The sentence as the posting states it. */
  text: opportunityBriefTextSchema,
  class: z.enum(jobReadingSentenceClasses),
});
export type JobReadingSentence = z.infer<typeof jobReadingSentenceSchema>;

/** One aspect of the role: quoted from the posting, or an inference that says it is one. */
export const jobReadingAspectSchema = z.discriminatedUnion("basis", [
  z.strictObject({
    basis: z.literal("quoted"),
    value: opportunityBriefTextSchema,
    excerpt: opportunityBriefExcerptSchema,
    sourceIds: opportunityBriefSourceIdsSchema,
  }),
  z.strictObject({
    basis: z.literal("inferred"),
    value: opportunityBriefTextSchema,
    /** The sentences the inference reads from. */
    sentenceIds: z.array(opportunityBriefIdSchema).min(1),
  }),
]);
export type JobReadingAspect = z.infer<typeof jobReadingAspectSchema>;

/** Why a requirement has its priority, in the posting's words. */
export const jobReadingRequirementReasonSchema = z.strictObject({
  requirementId: opportunityBriefIdSchema,
  excerpt: opportunityBriefExcerptSchema,
  sourceIds: opportunityBriefSourceIdsSchema,
});
export type JobReadingRequirementReason = z.infer<typeof jobReadingRequirementReasonSchema>;

/** An expectation the posting implies without stating: guidance, never a coverage target. */
export const jobReadingImpliedExpectationSchema = z.strictObject({
  id: opportunityBriefIdSchema,
  text: opportunityBriefTextSchema,
  sentenceIds: z.array(opportunityBriefIdSchema).min(1),
});
export type JobReadingImpliedExpectation = z.infer<typeof jobReadingImpliedExpectationSchema>;

const bounded = <T extends z.ZodType>(schema: T) =>
  z.array(schema).max(opportunityBriefMaximumCollectionEntries);

export const jobReadingSchema = z.strictObject({
  sentences: bounded(jobReadingSentenceSchema).min(1),
  mission: jobReadingAspectSchema,
  seniority: jobReadingAspectSchema.nullable(),
  scope: jobReadingAspectSchema.nullable(),
  domain: jobReadingAspectSchema.nullable(),
  requirementReasons: bounded(jobReadingRequirementReasonSchema),
  impliedExpectations: bounded(jobReadingImpliedExpectationSchema),
});
export type JobReading = z.infer<typeof jobReadingSchema>;

/** What the brief-level check reads from the brief around a reading. */
export interface JobReadingBrief {
  readonly jobReading?: JobReading | undefined;
  readonly sources: readonly { readonly id: string }[];
  readonly requirements: readonly { readonly id: string }[];
}

function duplicateIssues(
  ids: readonly string[],
  path: readonly PropertyKey[],
  label: string,
  context: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  for (const [index, id] of ids.entries()) {
    if (seen.has(id)) {
      context.addIssue({
        code: "custom",
        path: [...path, index],
        message: `${label} must be unique`,
      });
    }
    seen.add(id);
  }
}

/**
 * Cross-reference checks a reading needs from its brief: sentence and expectation ids are
 * unique, each sentence names a source of the brief, each reason names one of its requirements
 * at most once, and inferences cite sentences the reading holds.
 */
export function addJobReadingIssues(brief: JobReadingBrief, context: z.RefinementCtx): void {
  const reading = brief.jobReading;
  if (reading === undefined) return;
  const knownSources = new Set(brief.sources.map(({ id }) => id));
  const requirementIds = new Set(brief.requirements.map(({ id }) => id));
  const path = ["jobReading"] as const;
  duplicateIssues(
    reading.sentences.map(({ id }) => id),
    [...path, "sentences"],
    "job reading sentence ids",
    context,
  );
  duplicateIssues(
    reading.impliedExpectations.map(({ id }) => id),
    [...path, "impliedExpectations"],
    "implied expectation ids",
    context,
  );
  duplicateIssues(
    reading.requirementReasons.map(({ requirementId }) => requirementId),
    [...path, "requirementReasons"],
    "requirement reasons",
    context,
  );

  const sentenceIds = new Set(reading.sentences.map(({ id }) => id));
  const unknownSource = (ids: readonly string[], at: readonly PropertyKey[]): void => {
    if (ids.some((id) => !knownSources.has(id))) {
      context.addIssue({ code: "custom", path: [...at], message: "unknown brief source" });
    }
  };
  const unknownSentence = (ids: readonly string[], at: readonly PropertyKey[]): void => {
    if (ids.some((id) => !sentenceIds.has(id))) {
      context.addIssue({ code: "custom", path: [...at], message: "unknown job reading sentence" });
    }
  };

  for (const [index, sentence] of reading.sentences.entries()) {
    unknownSource([sentence.sourceId], [...path, "sentences", index, "sourceId"]);
  }
  for (const field of ["mission", "seniority", "scope", "domain"] as const) {
    const aspect = reading[field];
    if (aspect === null) continue;
    if (aspect.basis === "quoted") unknownSource(aspect.sourceIds, [...path, field, "sourceIds"]);
    else unknownSentence(aspect.sentenceIds, [...path, field, "sentenceIds"]);
  }
  for (const [index, reason] of reading.requirementReasons.entries()) {
    const at = [...path, "requirementReasons", index] as const;
    if (!requirementIds.has(reason.requirementId)) {
      context.addIssue({
        code: "custom",
        path: [...at, "requirementId"],
        message: "unknown requirement",
      });
    }
    unknownSource(reason.sourceIds, [...at, "sourceIds"]);
  }
  for (const [index, expectation] of reading.impliedExpectations.entries()) {
    unknownSentence(expectation.sentenceIds, [
      ...path,
      "impliedExpectations",
      index,
      "sentenceIds",
    ]);
  }
}
