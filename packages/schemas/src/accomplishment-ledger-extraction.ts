import { z } from "zod";

import { accomplishmentProofStrengths } from "./accomplishment-ledger.js";

/*
 * The accomplishment ledger as the model proposes it (#3504). The application numbers the
 * profile's subjects, facts and sources and sends them; the model answers with numbers, so it
 * never invents an id. The shape is plain for providers' strict modes, which compile it into a
 * grammar and refuse one too large: no bounds, no nullable branches, one repeated field shape.
 * A field the evidence gives no ground for is left out. The application checks every quote and number and
 * builds the bounded ledger itself.
 */

const numbers = (description: string) => z.array(z.number()).describe(description);

export const accomplishmentLedgerProposalFieldNames = [
  "action",
  "part",
  "scale",
  "outcome",
  "consequence",
  "skill",
] as const;

/**
 * One field of an entry. Entries hold a list of these rather than one object per field: a
 * single repeated shape keeps the provider's compiled grammar small enough to accept.
 */
const proposalField = z.strictObject({
  name: z
    .enum(accomplishmentLedgerProposalFieldNames)
    .describe(
      "action: what the candidate did; part: owned, led or contributed; scale: size in people, users, money, volume or systems; outcome: what changed; consequence: why it mattered; skill: one skill it shows (repeat for each).",
    ),
  basis: z.enum(["quoted", "inferred"]),
  value: z.string(),
  excerpt: z
    .string()
    .describe("Words copied exactly from the cited source, or empty when not quoted."),
  sourceNumber: z.number().describe("The source the excerpt is copied from, or 0."),
  entryNumbers: numbers("For an inference: other entries, by position from 1, it reads from."),
  factNumbers: numbers("For an inference: profile facts it reads from."),
});

/**
 * Why a subject's answer lists no entry (#3734). A fixed set rather than free text, so a build
 * can count and log it without carrying candidate material.
 */
export const accomplishmentLedgerNoEntriesReasons = [
  "has-entries",
  "no-work-in-sources",
  "work-not-by-candidate",
  "subject-unclear",
  "all-already-listed",
] as const;
export type AccomplishmentLedgerNoEntriesReason =
  (typeof accomplishmentLedgerNoEntriesReasons)[number];

export const accomplishmentLedgerProposalSchema = z.strictObject({
  entries: z
    .array(
      z.strictObject({
        subjectNumber: z.number().describe("The employment or project it belongs to."),
        roleFactNumbers: numbers("Profile facts that place it: role, employer, dates."),
        strength: z.enum(accomplishmentProofStrengths),
        fields: z
          .array(proposalField)
          .describe(
            "One action, one part, at most one scale, outcome and consequence, any skills.",
          ),
      }),
    )
    .describe("Every accomplishment the sources support, one per entry, none merged."),
  patterns: z.array(
    z.strictObject({
      kind: z.enum(["through-line", "progression"]),
      text: z.string(),
      entryNumbers: numbers("At least two entries, by position from 1."),
    }),
  ),
  noEntriesReason: z
    .enum(accomplishmentLedgerNoEntriesReasons)
    .describe(
      "has-entries when entries is not empty; otherwise why: no-work-in-sources, work-not-by-candidate, subject-unclear or all-already-listed.",
    ),
});
export type AccomplishmentLedgerProposal = z.infer<typeof accomplishmentLedgerProposalSchema>;

/**
 * The proposal as the application reads it: an answer from a call made before the reason
 * existed, or from a test double, may leave the reason out, which counts as unstated.
 */
export const accomplishmentLedgerAnswerSchema = accomplishmentLedgerProposalSchema.partial({
  noEntriesReason: true,
});

/** Draft-7 JSON schema for the provider-facing ledger proposal. */
export const accomplishmentLedgerProposalJsonSchema: Record<string, unknown> = (() => {
  const { $schema: _metadata, ...value } = z.toJSONSchema(accomplishmentLedgerProposalSchema, {
    target: "draft-7",
  });
  return value;
})();
