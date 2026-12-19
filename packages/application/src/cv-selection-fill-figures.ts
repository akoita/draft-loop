import type { ArtifactEvidenceReference } from "@draft-loop/schemas";
import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { extractMetricKeys } from "@draft-loop/validation";

import { type LedgerEvidenceContext, sourceReference } from "./ledger-entry-evidence.js";

/*
 * An accomplishment's quote can stop before a figure its wording holds: a long stack list names
 * "Electron 43" past the end of the passage kept with the entry. The line then cannot be added,
 * because the final checks refuse a figure its sources do not show (#3912). When the candidate's
 * own material states the same named figure elsewhere, that passage is cited too. A figure with
 * no name before it, or one no passage states with that name, is left alone: the line stays out.
 */

type Fact = NonNullable<LedgerEvidenceContext["facts"]>[number];

const namedFigure = /([\p{L}][\p{L}\p{N}.+#-]*)\s+(\d[\d.,]*\d|\d)(?![\p{L}\p{N}])/gu;

const metricsOf = (texts: readonly string[]) => new Set(extractMetricKeys(texts.join("\n")));

/** The entry's evidence, with the candidate's passages that state its unshown named figures. */
export function withNamedFigureEvidence(
  action: AccomplishmentLedgerEntry["action"],
  evidence: readonly ArtifactEvidenceReference[],
  facts: readonly Fact[],
): readonly ArtifactEvidenceReference[] {
  if (evidence.length === 0) return evidence;
  const shown = metricsOf(evidence.map(({ excerpt }) => excerpt));
  if (extractMetricKeys(action.value).every((metric) => shown.has(metric))) return evidence;
  const quotes = facts.flatMap(({ provenance }) =>
    provenance.flatMap((source) =>
      source.kind === "candidate-provided" && source.quote !== undefined
        ? [{ source, quote: source.quote, folded: source.quote.toLowerCase() }]
        : [],
    ),
  );
  const added: ArtifactEvidenceReference[] = [];
  for (const [phrase, , figure] of action.value.matchAll(namedFigure)) {
    if (figure === undefined || extractMetricKeys(figure).every((metric) => shown.has(metric)))
      continue;
    const stated = quotes.find(({ folded }) => folded.includes(phrase.toLowerCase()));
    if (stated === undefined) continue;
    added.push(sourceReference(stated.source, stated.quote));
    for (const metric of extractMetricKeys(stated.quote)) shown.add(metric);
  }
  // Only a complete answer helps: a line with one figure still unshown is refused all the same.
  return extractMetricKeys(action.value).every((metric) => shown.has(metric))
    ? [...evidence, ...added]
    : evidence;
}
