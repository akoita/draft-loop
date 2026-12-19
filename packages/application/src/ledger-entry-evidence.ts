import type { ArtifactEvidenceReference } from "@draft-loop/schemas";
import type {
  AccomplishmentLedgerEntry,
  AccomplishmentLedgerTextField,
} from "@draft-loop/schemas/accomplishment-ledger";

/** Where a candidate's own correction of an accomplishment is cited from. */
export const CANDIDATE_CORRECTION_SOURCE_PATH = "career-profile/your-correction";

/** Whether the candidate lets the entry appear in a CV: not marked wrong, and used in CVs. */
export function ledgerEntryUsableInCv(entry: AccomplishmentLedgerEntry): boolean {
  return entry.review?.wrong !== true && (entry.review?.usage ?? "cv") === "cv";
}

/** What an inferred field may read from: the ledger's other entries and the profile's facts. */
export interface LedgerEvidenceContext {
  readonly entries?: readonly AccomplishmentLedgerEntry[];
  readonly facts?: readonly {
    readonly id: string;
    readonly value: string;
    readonly provenance: readonly (Source & { readonly quote?: string | undefined })[];
  }[];
}

type Source = { readonly sourceId: string; readonly versionId: string; readonly kind: string };

export const sourceReference = (source: Source, excerpt: string): ArtifactEvidenceReference => ({
  sourcePath: `career-profile/source/${source.sourceId}`,
  locator: `version:${source.versionId}`,
  excerpt,
});

const textFields = (entry: AccomplishmentLedgerEntry): readonly AccomplishmentLedgerTextField[] =>
  [entry.action, entry.scale, entry.outcome, entry.consequence].filter((field) => field !== null);

/** The quotes and corrections a field holds itself; nothing for an inference. */
function ownReferences(field: AccomplishmentLedgerTextField): readonly ArtifactEvidenceReference[] {
  if (field.basis === "stated")
    return [{ sourcePath: CANDIDATE_CORRECTION_SOURCE_PATH, excerpt: field.value }];
  // A CV line rests on the candidate's own material, never on a public page alone.
  return field.basis === "quoted" && field.source.kind === "candidate-provided"
    ? [sourceReference(field.source, field.excerpt)]
    : [];
}

/**
 * What a CV line built from one accomplishment rests on: the source quote behind each quoted
 * field of the candidate's own material, the candidate's own words for each field they
 * corrected, and, for an inferred field, what the inference reads from: the candidate-provided
 * sources of the profile facts it names (the quote kept with the fact, else the reviewed fact's
 * value) and the quotes of the entries it names. An inference that names nothing known cites
 * nothing, and the final checks then say the line has no evidence.
 */
export function ledgerEntryEvidence(
  entry: AccomplishmentLedgerEntry,
  context: LedgerEvidenceContext = {},
): readonly ArtifactEvidenceReference[] {
  const entries = new Map((context.entries ?? []).map((other) => [other.id, other]));
  const facts = new Map((context.facts ?? []).map((fact) => [fact.id, fact]));
  const references = new Map<string, ArtifactEvidenceReference>();
  const cite = (found: readonly ArtifactEvidenceReference[]) => {
    for (const reference of found)
      references.set(`${reference.sourcePath}\n${reference.excerpt}`, reference);
  };
  for (const field of textFields(entry)) {
    if (field.basis !== "inferred") {
      cite(ownReferences(field));
      continue;
    }
    for (const factId of field.readsFrom.factIds) {
      const fact = facts.get(factId);
      for (const source of fact?.provenance ?? [])
        if (source.kind === "candidate-provided")
          cite([sourceReference(source, source.quote ?? fact?.value ?? "")]);
    }
    for (const entryId of field.readsFrom.entryIds) {
      const other = entries.get(entryId);
      if (other !== undefined && other.id !== entry.id && ledgerEntryUsableInCv(other))
        for (const read of textFields(other)) cite(ownReferences(read));
    }
  }
  return [...references.values()].slice(0, maximumLedgerEntryEvidence);
}

/** The most references one added line carries; an inference can read from many facts. */
export const maximumLedgerEntryEvidence = 12;
