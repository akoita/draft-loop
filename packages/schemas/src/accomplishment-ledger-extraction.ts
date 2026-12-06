import { z } from "zod";

import { accomplishmentParts, accomplishmentProofStrengths } from "./accomplishment-ledger.js";

/*
 * The accomplishment ledger as the model proposes it (#3504). The application numbers the
 * profile's subjects, facts and sources and sends them; the model answers with numbers, so it
 * never invents an id. The shape is plain for providers' strict modes, which compile it into a
 * grammar and refuse one too large: no bounds and no nullable branches. Basis "none" stands for
 * a field the evidence gives no ground for. The application checks every quote and number and
 * builds the bounded ledger itself.
 */

const numbers = (description: string) => z.array(z.number()).describe(description);

function field<Value extends z.ZodType>(value: Value) {
  return z.strictObject({
    basis: z.enum(["quoted", "inferred", "none"]),
    value,
    excerpt: z
      .string()
      .describe("Words copied exactly from the cited source, or empty when not quoted."),
    sourceNumber: z.number().describe("The source the excerpt is copied from, or 0."),
    entryNumbers: numbers("For an inference: other entries, by position from 1, it reads from."),
    factNumbers: numbers("For an inference: profile facts it reads from."),
  });
}

const textField = field(z.string());

export const accomplishmentLedgerProposalSchema = z.strictObject({
  entries: z
    .array(
      z.strictObject({
        subjectNumber: z.number().describe("The employment or project it belongs to."),
        roleFactNumbers: numbers("Profile facts that place it: role, employer, dates."),
        action: textField.describe("What the candidate did."),
        part: field(z.enum(accomplishmentParts)).describe("The candidate's own part in it."),
        scale: textField.describe("Size: people, users, money, volume, systems."),
        outcome: textField.describe("What changed as a result."),
        consequence: textField.describe("Why it mattered to the business or the team."),
        skills: z.array(textField),
        strength: z.enum(accomplishmentProofStrengths),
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
});
export type AccomplishmentLedgerProposal = z.infer<typeof accomplishmentLedgerProposalSchema>;

/** Draft-7 JSON schema for the provider-facing ledger proposal. */
export const accomplishmentLedgerProposalJsonSchema: Record<string, unknown> = (() => {
  const { $schema: _metadata, ...value } = z.toJSONSchema(accomplishmentLedgerProposalSchema, {
    target: "draft-7",
  });
  return value;
})();
