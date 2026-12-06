/*
 * Is an accomplishment ledger grounded in the profile it names (#3503)? Every subject and fact
 * it cites must be in that profile, every quote must occur in its cited source version, and a
 * quoted value may hold no number its quote lacks, so no metric is ever invented.
 */
import type { CanonicalCandidateProfileProvenanceReference } from "@draft-loop/schemas";
import {
  type AccomplishmentLedger,
  accomplishmentLedgerFields,
} from "@draft-loop/schemas/accomplishment-ledger";

export interface AccomplishmentLedgerContext {
  readonly subjectIds: ReadonlySet<string>;
  readonly factIds: ReadonlySet<string>;
  /** Whether the quote occurs in that exact source version, outside withheld text. */
  readonly quoteFound: (
    source: CanonicalCandidateProfileProvenanceReference,
    quote: string,
  ) => boolean;
}

export interface AccomplishmentLedgerCheck {
  /** Entry ids whose subject is not in the profile. */
  readonly unknownSubjects: readonly string[];
  /** Paths of fact references the profile does not hold. */
  readonly unknownFacts: readonly string[];
  /** Paths of quotes not found in their source. */
  readonly quotesNotInSource: readonly string[];
  /** Paths of quoted values holding a number their quote lacks. */
  readonly numbersNotInQuote: readonly string[];
  readonly ok: boolean;
}

const numberPattern = /\d+(?:[.,]\d+)*/gu;

/** Numbers in a text, with thousands separators and decimal commas made uniform. */
export function ledgerNumbers(text: string): readonly string[] {
  return (text.match(numberPattern) ?? []).map((value) =>
    value.replace(/[.,](?=\d{3}\b)/gu, "").replace(",", "."),
  );
}

export function checkAccomplishmentLedger(
  ledger: AccomplishmentLedger,
  context: AccomplishmentLedgerContext,
): AccomplishmentLedgerCheck {
  const unknownSubjects: string[] = [];
  const unknownFacts: string[] = [];
  const quotesNotInSource: string[] = [];
  const numbersNotInQuote: string[] = [];
  for (const entry of ledger.entries) {
    if (!context.subjectIds.has(entry.subjectId)) unknownSubjects.push(entry.id);
    entry.roleFactIds.forEach((id, index) => {
      if (!context.factIds.has(id)) unknownFacts.push(`${entry.id}.roleFactIds.${index}`);
    });
    for (const { path, field } of accomplishmentLedgerFields(entry)) {
      const at = `${entry.id}.${path}`;
      if (field.basis === "inferred") {
        field.readsFrom.factIds.forEach((id, index) => {
          if (!context.factIds.has(id)) unknownFacts.push(`${at}.readsFrom.factIds.${index}`);
        });
        continue;
      }
      // The candidate's own correction quotes no source: it is their statement.
      if (field.basis === "stated") continue;
      if (!context.quoteFound(field.source, field.excerpt)) quotesNotInSource.push(at);
      const quoted = new Set(ledgerNumbers(field.excerpt));
      if (ledgerNumbers(field.value).some((value) => !quoted.has(value)))
        numbersNotInQuote.push(at);
    }
  }
  return {
    unknownSubjects,
    unknownFacts,
    quotesNotInSource,
    numbersNotInQuote,
    ok:
      unknownSubjects.length +
        unknownFacts.length +
        quotesNotInSource.length +
        numbersNotInQuote.length ===
      0,
  };
}
