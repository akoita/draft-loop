import { z } from "zod";

import { jobReadingSentenceClasses } from "./opportunity-brief-job-reading.js";

/*
 * The job reading as the extraction model proposes it (#3489). The application numbers the
 * posting's sentences and sends them; the model answers with a class per sentence number, so it
 * never repeats the posting and cannot misquote it.
 *
 * The shape is kept plain for providers' strict modes, which compile it into a grammar and
 * refuse one too large: no length or count bounds, no numeric limits and no nullable branches.
 * An empty string or list stands for "none", and basis "none" for an aspect the posting gives
 * no ground for. The application checks the result against the brief's own bounded schema.
 */

const sentenceNumbers = z
  .array(z.number())
  .describe("Numbers of the supplied sentences this reads from.");

const aspect = z.strictObject({
  value: z.string(),
  basis: z.enum(["quoted", "inferred", "none"]),
  excerpt: z
    .string()
    .describe("A verbatim quote copied exactly from a cited source, or empty when not quoted."),
  sourceIds: z.array(z.string()),
  sentenceNumbers,
});

export const opportunityExtractionJobReadingSchema = z
  .strictObject({
    sentenceClasses: z
      .array(z.strictObject({ number: z.number(), class: z.enum(jobReadingSentenceClasses) }))
      .describe("One class for every supplied sentence number."),
    mission: aspect.describe("What the role exists to achieve."),
    seniority: aspect,
    scope: aspect,
    domain: aspect,
    requirementReasons: z.array(
      z.strictObject({
        requirementNumber: z
          .number()
          .describe("Position of the requirement in your requirements list, from 1."),
        excerpt: z.string(),
        sourceIds: z.array(z.string()),
      }),
    ),
    impliedExpectations: z.array(z.strictObject({ text: z.string(), sentenceNumbers })),
  })
  .nullable()
  .default(null);

export type OpportunityExtractionJobReading = z.infer<typeof opportunityExtractionJobReadingSchema>;
