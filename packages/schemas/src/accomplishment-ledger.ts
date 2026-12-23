import { z } from "zod";

import { canonicalCandidateProfileProvenanceReferenceSchema } from "./canonical-candidate-profile.js";
import { nonEmptyString, strictTimestampSchema } from "./schema-primitives.js";

/**
 * An accomplishment ledger (#3503): every accomplishment the candidate's evidence supports,
 * with the role it belongs to, the candidate's part, its scale and outcome, why it mattered,
 * the skills it shows and how strong a proof it is. Each field is quoted from an exact source
 * version or marked as an inference that names what it reads from. Patterns across roles,
 * such as a through-line or a progression, are always inferences over entries.
 *
 * A ledger is built once per reviewed profile version, never per run, and names that version.
 * The candidate's corrections (#3529) save further versions of the same ledger for the same
 * profile version: a corrected field holds the candidate's own words (basis `stated`), and an
 * entry's review can mark it wrong or set where it may be used.
 */

export const accomplishmentLedgerSchemaVersion = 1;
export const maximumAccomplishmentLedgerEntries = 1_000;
export const maximumAccomplishmentLedgerPatterns = 40;
export const maximumAccomplishmentLedgerSkills = 12;
export const maximumAccomplishmentLedgerTextLength = 1_000;
export const maximumAccomplishmentLedgerReferences = 20;
const maximumIdLength = 160;

export const accomplishmentParts = ["owned", "led", "contributed"] as const;
export type AccomplishmentPart = (typeof accomplishmentParts)[number];

/**
 * How strong a proof the entry is: a measured outcome (a number or a before-and-after), an
 * outcome the evidence states without a measure, or an activity with no stated outcome.
 */
export const accomplishmentProofStrengths = [
  "measured-outcome",
  "stated-outcome",
  "activity-only",
] as const;
export type AccomplishmentProofStrength = (typeof accomplishmentProofStrengths)[number];

export const accomplishmentPatternKinds = ["through-line", "progression"] as const;

/** Where the candidate lets an entry be used; the same levels as a profile fact's usage. */
export const accomplishmentUsageLevels = ["cv", "interview-only", "never-say"] as const;
export type AccomplishmentUsageLevel = (typeof accomplishmentUsageLevels)[number];

const idSchema = nonEmptyString.max(maximumIdLength);
const textSchema = nonEmptyString.max(maximumAccomplishmentLedgerTextLength);
const idsSchema = z.array(idSchema).max(maximumAccomplishmentLedgerReferences);

/** What an inference reads from: other ledger entries, profile facts, or both. */
const inferenceBasisSchema = z
  .strictObject({ entryIds: idsSchema, factIds: idsSchema })
  .refine((basis) => basis.entryIds.length + basis.factIds.length > 0, {
    message: "an inference names what it reads from",
  });

function ledgerField<Value extends z.ZodType>(value: Value) {
  return z.discriminatedUnion("basis", [
    z.strictObject({
      basis: z.literal("quoted"),
      value,
      /** The evidence's own words; the value must be read from them. */
      excerpt: textSchema,
      source: canonicalCandidateProfileProvenanceReferenceSchema,
    }),
    z.strictObject({ basis: z.literal("inferred"), value, readsFrom: inferenceBasisSchema }),
    /** The candidate's own words, given when they corrected the field. */
    z.strictObject({ basis: z.literal("stated"), value, statedAt: strictTimestampSchema }),
  ]);
}

export const accomplishmentLedgerTextFieldSchema = ledgerField(textSchema);
export type AccomplishmentLedgerTextField = z.infer<typeof accomplishmentLedgerTextFieldSchema>;

export const accomplishmentLedgerEntrySchema = z.strictObject({
  id: idSchema,
  /** The profile subject (one employment or project) the accomplishment belongs to. */
  subjectId: idSchema,
  /** Profile facts that place it: role, employer and dates. */
  roleFactIds: idsSchema.min(1),
  /** What was done, in the evidence's terms. */
  action: accomplishmentLedgerTextFieldSchema,
  part: ledgerField(z.enum(accomplishmentParts)),
  scale: accomplishmentLedgerTextFieldSchema.nullable(),
  outcome: accomplishmentLedgerTextFieldSchema.nullable(),
  /** Why it mattered to the business or the team. */
  consequence: accomplishmentLedgerTextFieldSchema.nullable(),
  skills: z.array(accomplishmentLedgerTextFieldSchema).max(maximumAccomplishmentLedgerSkills),
  strength: z.enum(accomplishmentProofStrengths),
  /** The candidate's review of the entry; absent until they touch it. */
  review: z
    .strictObject({
      /** The candidate says the entry is wrong: it stays on record but is never used. */
      wrong: z.boolean(),
      usage: z.enum(accomplishmentUsageLevels).optional(),
      reviewedAt: strictTimestampSchema,
    })
    .optional(),
});
export type AccomplishmentLedgerEntry = z.infer<typeof accomplishmentLedgerEntrySchema>;

export const accomplishmentLedgerPatternSchema = z.strictObject({
  id: idSchema,
  kind: z.enum(accomplishmentPatternKinds),
  text: textSchema,
  /** A pattern spans entries: at least two. */
  entryIds: idsSchema.min(2),
});
export type AccomplishmentLedgerPattern = z.infer<typeof accomplishmentLedgerPatternSchema>;

/** Every field of an entry, quoted or inferred, in a fixed order with its path. */
export function accomplishmentLedgerFields(entry: AccomplishmentLedgerEntry): readonly {
  readonly path: string;
  readonly field: AccomplishmentLedgerTextField | AccomplishmentLedgerEntry["part"];
}[] {
  const optional = (path: string, field: AccomplishmentLedgerTextField | null) =>
    field === null ? [] : [{ path, field }];
  return [
    { path: "action", field: entry.action },
    { path: "part", field: entry.part },
    ...optional("scale", entry.scale),
    ...optional("outcome", entry.outcome),
    ...optional("consequence", entry.consequence),
    ...entry.skills.map((field, index) => ({ path: `skills.${index}`, field })),
  ];
}

export const accomplishmentLedgerSchema = z
  .strictObject({
    schemaVersion: z.literal(accomplishmentLedgerSchemaVersion),
    id: idSchema,
    version: z.number().int().positive(),
    /** The version this one corrects; absent on a built version. */
    parentVersion: z.number().int().positive().optional(),
    createdAt: strictTimestampSchema,
    /** The reviewed profile version the ledger was built from. */
    profile: z.strictObject({
      id: idSchema,
      version: z.number().int().positive(),
      checksum: z.string().regex(/^[0-9a-f]{64}$/u),
    }),
    entries: z.array(accomplishmentLedgerEntrySchema).max(maximumAccomplishmentLedgerEntries),
    patterns: z.array(accomplishmentLedgerPatternSchema).max(maximumAccomplishmentLedgerPatterns),
  })
  .superRefine((ledger, context) => {
    if (ledger.parentVersion !== undefined && ledger.parentVersion >= ledger.version) {
      context.addIssue({
        code: "custom",
        path: ["parentVersion"],
        message: "a correction comes after the version it corrects",
      });
    }
    const entryIds = new Set<string>();
    ledger.entries.forEach((entry, index) => {
      if (entryIds.has(entry.id)) {
        context.addIssue({
          code: "custom",
          path: ["entries", index, "id"],
          message: "duplicate id",
        });
      }
      entryIds.add(entry.id);
    });
    ledger.entries.forEach((entry, index) => {
      for (const { field } of accomplishmentLedgerFields(entry)) {
        if (field.basis !== "inferred") continue;
        if (field.readsFrom.entryIds.some((id) => !entryIds.has(id))) {
          context.addIssue({
            code: "custom",
            path: ["entries", index],
            message: "an inference reads from an unknown entry",
          });
        }
      }
    });
    const patternIds = new Set<string>();
    ledger.patterns.forEach((pattern, index) => {
      if (patternIds.has(pattern.id) || entryIds.has(pattern.id)) {
        context.addIssue({
          code: "custom",
          path: ["patterns", index, "id"],
          message: "duplicate id",
        });
      }
      patternIds.add(pattern.id);
      if (pattern.entryIds.some((id) => !entryIds.has(id))) {
        context.addIssue({
          code: "custom",
          path: ["patterns", index, "entryIds"],
          message: "a pattern names an unknown entry",
        });
      }
    });
  });
export type AccomplishmentLedger = z.infer<typeof accomplishmentLedgerSchema>;

export const maximumAccomplishmentLedgerCorrections = 50;
export const accomplishmentLedgerCorrectableFields = [
  "action",
  "scale",
  "outcome",
  "consequence",
] as const;

/**
 * One correction the candidate makes to a ledger entry (#3529): a text field in their own words,
 * their part, the entry marked wrong (or right again), or where it may be used (null clears it).
 */
export const accomplishmentLedgerCorrectionSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("correct"),
    entryId: idSchema,
    field: z.enum(accomplishmentLedgerCorrectableFields),
    value: textSchema,
  }),
  z.strictObject({ kind: z.literal("part"), entryId: idSchema, part: z.enum(accomplishmentParts) }),
  z.strictObject({ kind: z.literal("wrong"), entryId: idSchema, wrong: z.boolean() }),
  z.strictObject({
    kind: z.literal("usage"),
    entryId: idSchema,
    usage: z.enum(accomplishmentUsageLevels).nullable(),
  }),
]);
export type AccomplishmentLedgerCorrection = z.infer<typeof accomplishmentLedgerCorrectionSchema>;

export const accomplishmentLedgerCorrectionsSchema = z
  .array(accomplishmentLedgerCorrectionSchema)
  .min(1)
  .max(maximumAccomplishmentLedgerCorrections);
