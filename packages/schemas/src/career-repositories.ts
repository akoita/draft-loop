import { z } from "zod";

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

/** Where the repository was found: named in the evidence, in the person's account, or typed. */
export const careerRepositoryOriginSchema = z.enum(["evidence", "account", "person"]);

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
