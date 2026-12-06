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
 */

export const accomplishmentLedgerSchemaVersion = 1;
export const maximumAccomplishmentLedgerEntries = 200;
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
