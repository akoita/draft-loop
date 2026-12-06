import { opportunityBriefMaximumCollectionEntries } from "@draft-loop/domain";
import { z } from "zod";

import {
  opportunityBriefMaximumExcerptLength,
  opportunityBriefSourceIdsSchema,
  opportunityBriefTextSchema,
  opportunityExtractionMaximumProposedExcerptLength,
} from "./opportunity-brief-fields.js";
import { jobReadingSentenceClasses } from "./opportunity-brief-job-reading.js";

/*
 * The job reading as the extraction model proposes it (#3489). The application numbers the
 * posting's sentences and sends them; the model answers with a class per sentence number, so it
 * never repeats the posting and cannot misquote it. Strict structured output needs every
 * property present, so an absent quote is null and an empty list stands for "none".
 */

const sentenceNumbers = z
  .array(z.number().int().positive())
  .max(opportunityBriefMaximumCollectionEntries)
  .describe("Numbers of the supplied sentences this reads from.");

const quote = z
  .string()
  .max(opportunityExtractionMaximumProposedExcerptLength)
  .nullable()
  .describe(
    `A verbatim quote of at most ${opportunityBriefMaximumExcerptLength} characters copied exactly from a cited source, or null when the value is an inference.`,
  );

const aspect = z.strictObject({
  value: opportunityBriefTextSchema,
  basis: z.enum(["quoted", "inferred"]),
  excerpt: quote,
  sourceIds: opportunityBriefSourceIdsSchema,
  sentenceNumbers,
});

export const opportunityExtractionJobReadingSchema = z
  .strictObject({
    sentenceClasses: z
      .array(
        z.strictObject({
          number: z.number().int().positive(),
          class: z.enum(jobReadingSentenceClasses),
        }),
      )
      .max(opportunityBriefMaximumCollectionEntries)
      .describe("One class for every supplied sentence number."),
    mission: aspect.describe("What the role exists to achieve."),
    seniority: aspect.nullable(),
    scope: aspect.nullable(),
    domain: aspect.nullable(),
    requirementReasons: z
      .array(
        z.strictObject({
          requirementNumber: z
            .number()
            .int()
            .positive()
            .describe("Position of the requirement in your requirements list, from 1."),
          excerpt: z.string().max(opportunityExtractionMaximumProposedExcerptLength),
          sourceIds: opportunityBriefSourceIdsSchema,
        }),
      )
      .max(opportunityBriefMaximumCollectionEntries),
    impliedExpectations: z
      .array(z.strictObject({ text: opportunityBriefTextSchema, sentenceNumbers }))
      .max(opportunityBriefMaximumCollectionEntries),
  })
  .nullable()
  .default(null);

export type OpportunityExtractionJobReading = z.infer<typeof opportunityExtractionJobReadingSchema>;
