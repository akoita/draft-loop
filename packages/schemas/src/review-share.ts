import { z } from "zod";

/** Who may open a shared review: the accounts named, or any signed-in account with the link. */
export const reviewShareAudiences = ["selected", "all"] as const;
export type ReviewShareAudience = (typeof reviewShareAudiences)[number];

/** How long a shared review stays available, in days. There is no "forever". */
export const reviewShareDays = [7, 30, 90] as const;

/** How long a new share lasts when the person does not choose. */
export const reviewShareDefaultDays = 30;

/** The most accounts one shared review names. */
export const reviewShareMaxEmails = 50;

/** What a reader sees beyond the CV text and the findings; each is off until switched on. */
export const reviewShareOptionsSchema = z.strictObject({
  contactDetails: z.boolean().describe("Email, phone, address and links."),
  evidenceQuotes: z.boolean().describe("The passages of the person's documents behind each line."),
  decisions: z.boolean().describe("What the person decided on each finding, with their reasons."),
});
export type ReviewShareOptions = z.infer<typeof reviewShareOptionsSchema>;

/** The email of an account a review is shared with, trimmed and lower-cased. */
export const reviewShareEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(320)
  .regex(/^[^\s@]+@[^\s@]+$/u, "must be an email address");

/** A secret link's token: 256 random bits as base64url. */
export const reviewShareTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);

/**
 * The copy of a review a reader sees: frozen when the person shares, already without what they
 * chose to hide. Nothing in it names the run, a claim, a source file or a cost.
 */
export const sharedReviewSchema = z.strictObject({
  /** The name on the CV, when its header has one. */
  candidateName: z.string().nullable(),
  /** The application's name, normally the job's title and employer. */
  job: z.string().nullable(),
  version: z.number().int().positive(),
  shows: reviewShareOptionsSchema,
  sections: z.array(
    z.strictObject({
      id: z.string(),
      title: z.string(),
      kind: z.string(),
      blocks: z.array(
        z.strictObject({
          id: z.string(),
          type: z.string(),
          text: z.string(),
          quotes: z.array(z.string()).optional(),
        }),
      ),
    }),
  ),
  findings: z.array(
    z.strictObject({
      id: z.string(),
      code: z.string(),
      severity: z.string(),
      message: z.string(),
      sectionId: z.string().optional(),
      requirement: z.string().optional(),
      decision: z.string().optional(),
      reason: z.string().optional(),
    }),
  ),
});
export type SharedReview = z.infer<typeof sharedReviewSchema>;
