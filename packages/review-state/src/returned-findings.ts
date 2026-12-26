import type { RunSnapshot } from "@draft-loop/orchestrator";

/**
 * The review ids of the blocking findings the last revision left unfixed: they blocked the version
 * before this one too, and the person had not set them aside. The ids are scoped to the reviewed
 * draft, so an evaluation of another version names none of the findings shown.
 */
export function returnedFindingIds(
  evaluation: RunSnapshot["latestEvaluation"],
): ReadonlySet<string> {
  const persisting = new Set(evaluation?.persistingFindingIdentities ?? []);
  return new Set(
    (evaluation?.blockingFindingRefs ?? [])
      .filter(({ identity }) => persisting.has(identity))
      .map(({ findingId }) => findingId),
  );
}
