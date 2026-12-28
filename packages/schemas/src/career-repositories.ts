import { z } from "zod";

import { factUsageKeySchema } from "./fact-usage.js";

/**
 * The code repositories a person lets Redakloop read for career facts (#4200), kept as the
 * `career-repositories.json` workspace setting. It holds repository names and switches, never
 * repository text.
 */

/** The most repositories a person can have turned on. */
export const maximumEnabledCareerRepositories = 10;
/** The most repositories kept, so an account with hundreds stays a short list. */
export const maximumCareerRepositories = 200;

export const careerRepositoryNameSchema = z
  .string()
  .max(140)
  .regex(/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/u, "must be owner/name");

/** The most one read may spend on its model call, and a person's reads in a month, in US dollars. */
export const careerRepositoryReadCapUsd = 0.25;
export const careerRepositoryMonthlyCapUsd = 1;

/**
 * Raised when a read finds clearly better facts than before. A repository read with an earlier
 * one is read again from the start on its next read, which replaces the facts it added.
 */
export const careerRepositoryReadingVersion = 2;

/** How long after a repository was read its new work is read by itself. */
export const careerRepositoryUpdateDays = 7;

/** How a read ended. Only `added`, `nothing-new` and `unchanged` read the repository's newest state. */
export const careerRepositoryReadOutcomes = [
  /** Facts entered the profile. */
  "added",
  /** Read, and the profile already said everything it supports. */
  "nothing-new",
  /** No commit since the last read, so nothing was read again. */
  "unchanged",
  /** There is no career profile to add facts to yet. */
  "no-profile",
  /** Someone else's repository with no commit by the person. */
  "no-contribution",
  "fork",
  /** GitHub has no public repository by that name. */
  "not-found",
  "github-busy",
  "github-unavailable",
  /** The person's monthly cap is reached. */
  "month-limit",
  /** The call could pass the cap for one read. */
  "too-large",
  "consent-required",
  /** The operator paused model calls, or the server has no model for this step. */
  "paused",
  "failed",
] as const;
export type CareerRepositoryReadOutcome = (typeof careerRepositoryReadOutcomes)[number];

export const careerRepositoryReadSchema = z.strictObject({
  at: z.string(),
  outcome: z.enum(careerRepositoryReadOutcomes),
  /** The commit that was read, which a later read compares with. */
  commit: z.string().max(64).optional(),
  documents: z.number().int().nonnegative().optional().describe("Files and releases read."),
  pullRequests: z.number().int().nonnegative().optional().describe("Merged pull requests read."),
  leftOut: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe("Passages left out as a possible secret or an instruction to a model."),
  added: z.number().int().nonnegative().optional().describe("Facts this read added."),
  disagreements: z
    .array(z.strictObject({ found: z.string().max(2_000), profile: z.string().max(2_000) }))
    .max(10)
    .optional()
    .describe("What the repository says differently from the profile; nothing was replaced."),
});
export type CareerRepositoryRead = z.infer<typeof careerRepositoryReadSchema>;

/** Where the repository was found: named in the evidence, in the person's account, or typed. */
export const careerRepositoryOriginSchema = z.enum(["evidence", "account", "person"]);

/** Where the read under way is, for the page to show; one repository is read at a time. */
export const careerRepositoryProgressSchema = z.strictObject({
  at: z.string().describe("When this step began."),
  step: z
    .enum(["fetching", "finding", "saving"])
    .describe(
      "Asking GitHub for pages, looking for facts in them, or adding facts to the profile.",
    ),
  part: z.number().int().positive().optional().describe("Which part the model reads now."),
  parts: z.number().int().positive().optional().describe("How many parts it reads."),
});
export type CareerRepositoryProgress = z.infer<typeof careerRepositoryProgressSchema>;

export const careerRepositorySchema = z.strictObject({
  name: careerRepositoryNameSchema.describe("The repository as owner/name."),
  origin: careerRepositoryOriginSchema.describe(
    "Where it was found: named in the career evidence, in the person's GitHub account, or added by the person.",
  ),
  yours: z.boolean().describe("Whether its owner is a GitHub account the evidence says is theirs."),
  enabled: z.boolean().describe("Whether Redakloop may read it while the main switch is on."),
  fork: z.boolean().optional().describe("Whether it is a fork; absent until GitHub was asked."),
  description: z.string().max(400).optional(),
  pushedAt: z.string().max(40).optional().describe("When it last received a commit."),
  requestedAt: z.string().optional().describe("When a read was asked for that has not ended yet."),
  reading: careerRepositoryProgressSchema
    .optional()
    .describe("The step of the read under way; absent while a read asked for waits its turn."),
  lastRead: careerRepositoryReadSchema.optional(),
  /** The commit whose facts the profile holds, kept when a later read fails. */
  readCommit: z.string().max(64).optional(),
  /** The `careerRepositoryReadingVersion` its facts come from; absent for the first one. */
  readingVersion: z.number().int().positive().optional(),
  /** When that commit was read; a later read asks only for what came after. */
  readAt: z.string().optional(),
  newWorkAt: z
    .string()
    .optional()
    .describe("When a daily check first saw commits that were not read yet."),
  /** The facts its reads added, by usage key, for undo. */
  factKeys: z.array(factUsageKeySchema).max(1_000).optional(),
});
export type CareerRepository = z.infer<typeof careerRepositorySchema>;

export const careerRepositoriesSettingsSchema = z.strictObject({
  schemaVersion: z.literal(1),
  /** The main switch. Nothing is read while it is off. */
  enabled: z.boolean(),
  /** The person's GitHub accounts, as their evidence names them. */
  logins: z.array(z.string().max(39)).max(10),
  repositories: z.array(careerRepositorySchema).max(maximumCareerRepositories),
  searchedAt: z.string().optional(),
  /** When the repositories were last checked for new work. */
  checkedAt: z.string().optional(),
  /** Facts the person removed, by usage key: a read never adds them again. */
  removed: z.array(factUsageKeySchema).max(4_000).optional(),
  /** What this month's reads cost, in US dollars. */
  spend: z
    .strictObject({ month: z.string().regex(/^\d{4}-\d{2}$/u), usd: z.number().nonnegative() })
    .optional(),
});
export type CareerRepositoriesSettings = z.infer<typeof careerRepositoriesSettingsSchema>;

export const emptyCareerRepositories: CareerRepositoriesSettings = {
  schemaVersion: 1,
  enabled: false,
  logins: [],
  repositories: [],
};

export const careerRepositoriesChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("switch"), enabled: z.boolean() }),
  z.strictObject({
    kind: z.literal("repository"),
    name: careerRepositoryNameSchema,
    enabled: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("add"),
    address: z.string().trim().min(3).max(300).describe("A GitHub address or owner/name."),
  }),
]);
export type CareerRepositoriesChange = z.infer<typeof careerRepositoriesChangeSchema>;
