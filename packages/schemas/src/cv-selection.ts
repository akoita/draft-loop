import { z } from "zod";

import { maximumAccomplishmentLedgerEntries } from "./accomplishment-ledger.js";
import { nonEmptyString, strictTimestampSchema } from "./schema-primitives.js";

/**
 * A CV run's selection (#3537): which accomplishments the CV must keep, decided before the writer
 * starts. It names the ledger version it read and lists the roles the CV shows, in order. Every
 * usable ledger entry gets a tier: must-include, should-include or cut, with the requirements it
 * answers and a reason. Requirements no entry answers are listed, so a gap is said, not hidden.
 */

export const cvSelectionSchemaVersion = 1;
export const cvSelectionTiers = ["must-include", "should-include", "cut"] as const;
export type CvSelectionTier = (typeof cvSelectionTiers)[number];

/** How strongly an entry answers a requirement, as graded. */
export const cvSelectionSupports = ["supports", "partly-supports"] as const;

/**
 * Every usable ledger entry gets a tier, so a selection is as long as its ledger. A smaller bound
 * here made the whole selection step fail on a ledger past it, and the run went on without one.
 */
export const maximumCvSelectionEntries = maximumAccomplishmentLedgerEntries;
/** A project with at least this many entries is a major one: its best number has a place (#4020). */
export const majorProjectEntries = 6;
const maximumRoles = 60;
const maximumRequirements = 200;
const maximumReasonLength = 300;
const idSchema = nonEmptyString.max(160);

export const cvSelectionRoleSchema = z.strictObject({
  subjectId: idSchema,
  /** The role line as the profile states it: role, employer and dates when known. */
  role: nonEmptyString.max(200).optional(),
  employer: nonEmptyString.max(200).optional(),
  dates: nonEmptyString.max(120).optional(),
  /** True when the dates could not be read, so the role's place is its profile order. */
  undated: z.boolean(),
});
export type CvSelectionRole = z.infer<typeof cvSelectionRoleSchema>;

export const cvSelectionItemSchema = z.strictObject({
  entryId: idSchema,
  subjectId: idSchema,
  tier: z.enum(cvSelectionTiers),
  answers: z
    .array(z.strictObject({ requirementId: idSchema, support: z.enum(cvSelectionSupports) }))
    .max(40),
  reason: nonEmptyString.max(maximumReasonLength),
});
export type CvSelectionItem = z.infer<typeof cvSelectionItemSchema>;

export const cvSelectionSchema = z
  .strictObject({
    schemaVersion: z.literal(cvSelectionSchemaVersion),
    createdAt: strictTimestampSchema,
    ledger: z.strictObject({ id: idSchema, version: z.number().int().positive() }),
    roles: z.array(cvSelectionRoleSchema).max(maximumRoles),
    items: z.array(cvSelectionItemSchema).max(maximumCvSelectionEntries),
    /** Requirements no kept entry answers. */
    unansweredRequirementIds: z.array(idSchema).max(maximumRequirements),
    /**
     * Usable entries the job check gave no answer for (#4102). Every other entry was read against
     * every requirement, so one with no answers was judged to meet none. Absent on selections made
     * before the whole list was checked, when an entry with no answers may never have been read.
     */
    uncheckedEntryIds: z.array(idSchema).max(maximumCvSelectionEntries).optional(),
  })
  .superRefine((selection, context) => {
    const roles = new Set<string>();
    selection.roles.forEach((role, index) => {
      if (roles.has(role.subjectId)) {
        context.addIssue({ code: "custom", path: ["roles", index], message: "duplicate role" });
      }
      roles.add(role.subjectId);
    });
    const entriesOf = new Map<string, number>();
    for (const { subjectId } of selection.items) {
      entriesOf.set(subjectId, (entriesOf.get(subjectId) ?? 0) + 1);
    }
    const isMajorProject = (subjectId: string) =>
      (entriesOf.get(subjectId) ?? 0) >= majorProjectEntries;
    const entries = new Set<string>();
    selection.items.forEach((item, index) => {
      if (entries.has(item.entryId)) {
        context.addIssue({ code: "custom", path: ["items", index], message: "duplicate entry" });
      }
      entries.add(item.entryId);
      const hasPlace =
        item.answers.length > 0 || roles.has(item.subjectId) || isMajorProject(item.subjectId);
      if (item.tier !== "cut" && !hasPlace) {
        context.addIssue({
          code: "custom",
          path: ["items", index],
          message:
            "a kept entry answers a requirement or belongs to a listed role or a major project",
        });
      }
    });
  });
export type CvSelection = z.infer<typeof cvSelectionSchema>;

export interface CvSelectionContext {
  readonly entryIds: ReadonlySet<string>;
  readonly requirementIds: ReadonlySet<string>;
}

/**
 * Names in the selection that the run does not know: entries outside the ledger version it read,
 * and requirements outside the run's brief. Empty when the selection fits the run.
 */
export function cvSelectionUnknownIds(
  selection: CvSelection,
  context: CvSelectionContext,
): readonly string[] {
  const unknown = new Set<string>();
  for (const item of selection.items) {
    if (!context.entryIds.has(item.entryId)) unknown.add(item.entryId);
    for (const { requirementId } of item.answers) {
      if (!context.requirementIds.has(requirementId)) unknown.add(requirementId);
    }
  }
  for (const id of selection.unansweredRequirementIds) {
    if (!context.requirementIds.has(id)) unknown.add(id);
  }
  for (const id of selection.uncheckedEntryIds ?? []) {
    if (!context.entryIds.has(id)) unknown.add(id);
  }
  return [...unknown];
}
