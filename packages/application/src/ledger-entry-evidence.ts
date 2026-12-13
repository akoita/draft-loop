import type { ArtifactEvidenceReference } from "@draft-loop/schemas";
import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";

/** Where a candidate's own correction of an accomplishment is cited from. */
export const CANDIDATE_CORRECTION_SOURCE_PATH = "career-profile/your-correction";

/** Whether the candidate lets the entry appear in a CV: not marked wrong, and used in CVs. */
export function ledgerEntryUsableInCv(entry: AccomplishmentLedgerEntry): boolean {
  return entry.review?.wrong !== true && (entry.review?.usage ?? "cv") === "cv";
}

/**
 * What a CV line built from one accomplishment rests on: the source quote behind each quoted
 * field of the candidate's own material, and the candidate's own words for each field they
 * corrected. An inferred field cites nothing, so an entry made of inferences alone gives no evidence and the final checks say so.
 */
export function ledgerEntryEvidence(
  entry: AccomplishmentLedgerEntry,
): readonly ArtifactEvidenceReference[] {
  const references = new Map<string, ArtifactEvidenceReference>();
  for (const field of [entry.action, entry.scale, entry.outcome, entry.consequence]) {
    if (field === null || field.basis === "inferred") continue;
    // A CV line rests on the candidate's own material, never on a public page alone.
    if (field.basis === "quoted" && field.source.kind !== "candidate-provided") continue;
    const reference: ArtifactEvidenceReference =
      field.basis === "quoted"
        ? {
            sourcePath: `career-profile/source/${field.source.sourceId}`,
            locator: `version:${field.source.versionId}`,
            excerpt: field.excerpt,
          }
        : { sourcePath: CANDIDATE_CORRECTION_SOURCE_PATH, excerpt: field.value };
    references.set(`${reference.sourcePath}\n${reference.excerpt}`, reference);
  }
  return [...references.values()];
}
