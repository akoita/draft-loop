import type { ArtifactEvidenceReference } from "@draft-loop/schemas";
import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { extractMetricKeys } from "@draft-loop/validation";

/*
 * A line the app adds says what was done. When the profile also states a measured result, the
 * line gives it too: "ran the evaluation" says little beside "all 40 cases passed" (#4110). Only a
 * result that reads as a sentence, holds a figure the action does not, and whose every figure is
 * in the passages the line cites is used. The outcome comes before the scale.
 */

/** The most words an added line holds with its result; past it, the line keeps the action only. */
export const maximumWordsWithResult = 45;
/** Shorter fields are fragments, such as "27 spec files". */
const minimumResultWords = 6;

const wordCount = (text: string) => text.trim().split(/\s+/u).filter(Boolean).length;

/** The measured result to state after the action, if the entry holds one that fits. */
export function measuredResult(
  entry: Pick<AccomplishmentLedgerEntry, "action" | "outcome" | "scale">,
  evidence: readonly ArtifactEvidenceReference[],
): string | undefined {
  const shown = new Set(extractMetricKeys(evidence.map(({ excerpt }) => excerpt).join("\n")));
  const said = new Set(extractMetricKeys(entry.action.value));
  for (const field of [entry.outcome, entry.scale]) {
    const text = field?.value.trim() ?? "";
    if (!/^\p{Lu}/u.test(text) || wordCount(text) < minimumResultWords) continue;
    if (wordCount(entry.action.value) + wordCount(text) > maximumWordsWithResult) continue;
    const metrics = extractMetricKeys(text);
    if (metrics.some((metric) => !said.has(metric)) && metrics.every((metric) => shown.has(metric)))
      return text;
  }
  return undefined;
}
