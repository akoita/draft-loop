import {
  type CanonicalCandidateProfileExtractionInput,
  type CanonicalCandidateProfileExtractionMaterial,
  type CanonicalCandidateProfileExtractionPort,
  type CanonicalCandidateProfileExtractionResult,
  maximumCanonicalCandidateProfileExtractionCharacters,
  maximumCanonicalCandidateProfileExtractionSources,
  processCanonicalCandidateProfileExtraction,
} from "./candidate-profile-extraction.js";
import { canonicalCandidateProfileProviderInputKey } from "./candidate-profile-extraction-sources.js";
import {
  planCanonicalProfileExtractionCalls,
  proactivePlanMaximumCallCount,
} from "./canonical-profile-extraction-plan.js";
import type { CanonicalProfileExtractionProgressListener } from "./canonical-profile-extraction-progress.js";
import { hasCanonicalProfileSourceAboveUnplannedBound } from "./canonical-profile-unboundable-sources.js";
import { CliUserError } from "./cli-user-error.js";

/** The most operations one derivation makes: about 1.5 million characters and under 300 calls. */
export const maximumCanonicalProfileExtractionBatches = 3;

export const canonicalProfileTooMuchEvidenceMessage =
  "The selected career evidence is too large to read in one update, so nothing was read and the profile is unchanged. Update only the changed files, or select fewer sources.";

type BatchSource = Pick<
  CanonicalCandidateProfileExtractionMaterial,
  "id" | "text" | "checksum" | "mediaType" | "evidenceKind"
>;

/** Copies of one file. An operation reads the first and cites them all, so they stay together. */
type Copies<Source> = readonly [Source, ...Source[]];

/**
 * Files are packed up to this many calls, short of the operation's cap, because a window whose
 * answer overflows is halved and each half counts against that cap too.
 */
const packedCallCount = 80;

/** Whether one extraction operation reads every one of these files, large ones in windows. */
function fitsOneOperation(
  files: readonly Copies<BatchSource>[],
  maximumCalls = proactivePlanMaximumCallCount,
): boolean {
  const read = files.map(([first]) => first);
  return (
    files.flat().length <= maximumCanonicalCandidateProfileExtractionSources &&
    read.reduce((total, source) => total + source.text.length, 0) <=
      maximumCanonicalCandidateProfileExtractionCharacters &&
    (!hasCanonicalProfileSourceAboveUnplannedBound(read) ||
      (planCanonicalProfileExtractionCalls(read)?.length ?? Number.POSITIVE_INFINITY) <=
        maximumCalls)
  );
}

function groupCopies<Source extends BatchSource>(
  sources: readonly Source[],
): readonly Copies<Source>[] {
  const files = new Map<string, [Source, ...Source[]]>();
  for (const source of sources) {
    const key = canonicalCandidateProfileProviderInputKey(source);
    const copies = files.get(key);
    if (copies === undefined) files.set(key, [source]);
    else copies.push(source);
  }
  return [...files.values()];
}

/**
 * Splits the sources into the extraction operations that read all of them. One operation has a
 * cap on its calls and characters; past it the files are packed, largest first, into as few
 * operations as fit, so none is ever left out. More evidence than a derivation may read is
 * refused before any call, with the reason.
 */
export function planCanonicalProfileExtractionBatches<Source extends BatchSource>(
  sources: readonly Source[],
): readonly (readonly Source[])[] {
  if (sources.length === 0) return [];
  const files = groupCopies(sources);
  if (fitsOneOperation(files)) return [sources];
  const batches: Copies<Source>[][] = [];
  for (const file of [...files].sort(([a], [b]) => b.text.length - a.text.length)) {
    const open = batches.find((batch) => fitsOneOperation([...batch, file], packedCallCount));
    if (open === undefined) batches.push([file]);
    else open.push(file);
  }
  if (batches.length > maximumCanonicalProfileExtractionBatches) {
    throw new CliUserError(canonicalProfileTooMuchEvidenceMessage);
  }
  return batches.map((batch) => batch.flat());
}

/** One progress over all operations: an operation not started yet counts with its planned calls. */
function overallProgress(
  listener: CanonicalProfileExtractionProgressListener,
  planned: readonly number[],
  index: number,
): CanonicalProfileExtractionProgressListener {
  const sum = (calls: readonly number[]) => calls.reduce((total, count) => total + count, 0);
  const before = sum(planned.slice(0, index));
  const after = sum(planned.slice(index + 1));
  return ({ completedCalls, plannedCalls }) =>
    listener({
      completedCalls: before + completedCalls,
      plannedCalls: before + plannedCalls + after,
    });
}

/**
 * Runs the operations one after the other. An operation that fails answers with an issue naming
 * its sources, so the others keep their facts and the next update reads the failed ones again.
 */
export async function extractCanonicalProfileBatches(
  port: CanonicalCandidateProfileExtractionPort,
  batches: readonly (readonly CanonicalCandidateProfileExtractionMaterial[])[],
  input: Omit<CanonicalCandidateProfileExtractionInput, "sources"> & {
    readonly maxOutputTokens?: number | undefined;
  },
): Promise<readonly CanonicalCandidateProfileExtractionResult[]> {
  const { maxOutputTokens, onProgress, operationId, ...shared } = input;
  const planned = batches.map(
    (sources) => planCanonicalProfileExtractionCalls(sources, maxOutputTokens)?.length ?? 1,
  );
  const results: CanonicalCandidateProfileExtractionResult[] = [];
  for (const [index, sources] of batches.entries()) {
    results.push(
      await processCanonicalCandidateProfileExtraction(port, {
        ...shared,
        operationId: index === 0 ? operationId : `${operationId}-${index + 1}`,
        sources,
        ...(onProgress === undefined
          ? {}
          : { onProgress: overallProgress(onProgress, planned, index) }),
      }),
    );
  }
  return results;
}
