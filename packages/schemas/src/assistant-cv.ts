import { z } from "zod";

import { artifactSectionKinds } from "./index.js";

/**
 * A CV the candidate's own assistant writes (#4385): the material Redakloop hands over, the CV the
 * assistant sends back with a source for every line, and what the check answers. Redakloop checks
 * the lines by code and never rewrites them.
 */

export const maximumAssistantCvSections = 20;
export const maximumAssistantCvLines = 200;
export const maximumAssistantCvLineCharacters = 2_000;
export const maximumAssistantCvLineSources = 30;

export const assistantCvMaterialIdSchema = z
  .string()
  .regex(/^cvm_[0-9a-f]{32}$/u, "must be a CV material id");

export const assistantCvSchema = z.strictObject({
  sections: z
    .array(
      z.strictObject({
        title: z.string().trim().min(1).max(200),
        kind: z.enum(artifactSectionKinds),
        lines: z
          .array(
            z.strictObject({
              type: z.enum(["paragraph", "bullet"]),
              text: z.string().trim().min(1).max(maximumAssistantCvLineCharacters),
              sources: z
                .array(z.string().trim().min(1).max(200))
                .max(maximumAssistantCvLineSources)
                .describe("The ids of the passages the line was written from, such as E12."),
            }),
          )
          .min(1)
          .max(maximumAssistantCvLines),
      }),
    )
    .min(1)
    .max(maximumAssistantCvSections)
    .refine(
      (sections) =>
        sections.reduce((count, { lines }) => count + lines.length, 0) <= maximumAssistantCvLines,
      `must hold at most ${maximumAssistantCvLines} lines`,
    )
    .describe("The whole CV in reading order, the header section first."),
});
export type AssistantCv = z.infer<typeof assistantCvSchema>;

export const assistantCvMaterialPageSchema = z.object({
  material_id: assistantCvMaterialIdSchema.describe(
    "Names this exact material; send it with the CV, so its passage ids mean the same passages.",
  ),
  page: z.number().int().min(1),
  pages: z.number().int().min(1).describe("Read every page before writing."),
  brief: z.string().optional().describe("On the first page: how to write and send the CV."),
  job: z
    .object({
      description: z.string(),
      requirements: z.array(z.object({ id: z.string(), text: z.string(), priority: z.string() })),
      candidate_instructions: z.string(),
      writing_rules: z.unknown().optional(),
      language: z.string(),
    })
    .optional()
    .describe("On the first page: the job and the candidate's own rules."),
  passages: z
    .array(z.object({ source: z.string(), passages: z.record(z.string(), z.string()) }))
    .describe("The career evidence by source: each key is a passage's id, each value its text."),
});
export type AssistantCvMaterialPage = z.infer<typeof assistantCvMaterialPageSchema>;

const reasonsSchema = z.array(
  z.object({
    line: z.string().describe("The line's place in the CV, such as L4 for the fourth line."),
    text: z.string(),
    reasons: z.array(z.string()),
  }),
);

export const assistantCvCheckSchema = z.object({
  material_id: assistantCvMaterialIdSchema,
  accepted: z.boolean().describe("True when no line is refused."),
  refused: reasonsSchema.describe(
    "Lines that state a figure, date or address no passage holds, or that name no passage.",
  ),
  questions: reasonsSchema.describe(
    "Lines to read again: a word or figure the cited passages do not hold. Not refused.",
  ),
  notes: z.array(z.string()).describe("What is wrong with the CV as a whole, such as its length."),
});
export type AssistantCvCheck = z.infer<typeof assistantCvCheckSchema>;
