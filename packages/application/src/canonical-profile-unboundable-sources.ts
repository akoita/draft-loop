import {
  type CanonicalCandidateProfileExtractionSource,
  maximumUnplannedCanonicalCandidateProfileExtractionSourceCharacters,
} from "./candidate-profile-extraction.js";

export const canonicalProfileUnboundableSourceMessage = `A selected source is too large to extract in bounded windows alongside the other selected sources. Select fewer sources, or split it into smaller files, and derive again.`;

/** Whether any source is too large to be sent whole in one provider request. */
export function hasCanonicalProfileSourceAboveUnplannedBound(
  sources: readonly Pick<CanonicalCandidateProfileExtractionSource, "text">[],
): boolean {
  return sources.some(
    (source) =>
      source.text.length > maximumUnplannedCanonicalCandidateProfileExtractionSourceCharacters,
  );
}
