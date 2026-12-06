import {
  opportunityBriefMaximumCollectionEntries,
  opportunityExtractionContradictionFields,
  opportunityExtractionSchemaVersion,
  requirementPriorities,
} from "@draft-loop/domain";
import { z } from "zod";

import {
  opportunityBriefMaximumExcerptLength,
  opportunityBriefSourceIdsSchema,
  opportunityBriefTextSchema,
  opportunityExtractionMaximumProposedExcerptLength,
} from "./opportunity-brief-fields.js";
import { opportunityExtractionJobReadingSchema } from "./opportunity-extraction-job-reading.js";

export type { OpportunityExtractionJobReading } from "./opportunity-extraction-job-reading.js";

const opportunityExtractionSourcedTextSchema = z.strictObject({
  value: opportunityBriefTextSchema,
  sourceIds: opportunityBriefSourceIdsSchema,
});

// Strict structured output needs every property present, so an absent quote is null. The
// 300-character brief bound is enforced by excerpt verification, which drops a longer quote
// instead of failing the whole extraction.
const opportunityExtractionExcerptSchema = z
  .string()
  .max(opportunityExtractionMaximumProposedExcerptLength)
  .nullable()
  .describe(
    `A short verbatim quote of at most ${opportunityBriefMaximumExcerptLength} characters copied exactly from a cited source text that supports this entry, or null if none applies. Never paraphrase.`,
  );

const opportunityExtractionResponsibilitySchema = z.strictObject({
  text: opportunityBriefTextSchema,
  sourceIds: opportunityBriefSourceIdsSchema,
  excerpt: opportunityExtractionExcerptSchema,
});

const opportunityExtractionRequirementSchema = z.strictObject({
  text: opportunityBriefTextSchema,
  priority: z.enum(requirementPriorities),
  sourceIds: opportunityBriefSourceIdsSchema,
  excerpt: opportunityExtractionExcerptSchema,
});

const opportunityExtractionPrioritySchema = z.strictObject({
  text: opportunityBriefTextSchema,
  sourceIds: opportunityBriefSourceIdsSchema,
});

const opportunityExtractionContradictionSourceIdsSchema = opportunityBriefSourceIdsSchema.min(2);

const opportunityExtractionContradictionSchema = z.strictObject({
  field: z.enum(opportunityExtractionContradictionFields),
  sourceIds: opportunityExtractionContradictionSourceIdsSchema,
});

/** Provider-facing opportunity extraction output without application-owned metadata. */
export const opportunityExtractionProposalSchema = z.strictObject({
  schemaVersion: z.literal(opportunityExtractionSchemaVersion),
  role: opportunityExtractionSourcedTextSchema.nullable(),
  employer: opportunityExtractionSourcedTextSchema.nullable(),
  // Where the job is (city, country or remote), as the posting states it (#2805). The provider
  // schema requires it; an answer without it still parses as null.
  location: opportunityExtractionSourcedTextSchema
    .nullable()
    .default(null)
    .describe("Where the job is based (city and country, or remote), as stated, or null."),
  responsibilities: z
    .array(opportunityExtractionResponsibilitySchema)
    .max(opportunityBriefMaximumCollectionEntries),
  requirements: z
    .array(opportunityExtractionRequirementSchema)
    .max(opportunityBriefMaximumCollectionEntries),
  priorities: z
    .array(opportunityExtractionPrioritySchema)
    .max(opportunityBriefMaximumCollectionEntries),
  contradictions: z
    .array(opportunityExtractionContradictionSchema)
    .max(opportunityBriefMaximumCollectionEntries),
  // The job reading (#3489), asked for only by prompts that send numbered sentences.
  jobReading: opportunityExtractionJobReadingSchema,
});

export type OpportunityExtractionProposal = z.infer<typeof opportunityExtractionProposalSchema>;

function providerJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _metadata, ...value } = z.toJSONSchema(schema, { target: "draft-7" });
  return value;
}

/** Draft-7 JSON schema for the provider-facing opportunity extraction output, without a reading. */
export const opportunityExtractionProposalJsonSchema = providerJsonSchema(
  opportunityExtractionProposalSchema.omit({ jobReading: true }),
);

/**
 * The job reading's own output (#3489), asked for in a second call: with the brief's fields in
 * one schema, a provider's strict mode compiles a grammar it refuses as too large.
 */
export const opportunityExtractionJobReadingJsonSchema = providerJsonSchema(
  z.strictObject({ jobReading: opportunityExtractionJobReadingSchema.unwrap().unwrap() }),
);
