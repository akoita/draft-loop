import type { ScoredEvidenceChunk } from "@draft-loop/domain";

/*
 * The headings each passage stands under in its source. Sources are cut at blank lines, so a job's
 * employer, title and dates are often a passage of their own, apart from the text about that job.
 * Read alone, that text says nothing of who or when, and a true line written from it looks invented.
 */

const headingPattern = /^\s{0,3}(#{1,6})\s+\S/gmu;

const levelsIn = (text: string): readonly number[] =>
  [...text.matchAll(headingPattern)].map((match) => match[1]?.length ?? 0);

/** The ids of the passages that hold the headings above each passage, the widest first. */
export function headingsAbove(
  chunks: readonly Pick<ScoredEvidenceChunk, "id" | "sourceId" | "ordinal" | "text">[],
): ReadonlyMap<string, readonly string[]> {
  const above = new Map<string, readonly string[]>();
  const inOrder = [...chunks].sort((left, right) =>
    left.sourceId === right.sourceId
      ? left.ordinal - right.ordinal
      : left.sourceId < right.sourceId
        ? -1
        : 1,
  );
  let open: { readonly level: number; readonly id: string }[] = [];
  let previous: (typeof inOrder)[number] | undefined;
  for (const chunk of inOrder) {
    // A passage the run did not retrieve may hold the heading that closes the ones above.
    if (chunk.sourceId !== previous?.sourceId || chunk.ordinal !== previous.ordinal + 1) open = [];
    previous = chunk;
    const levels = levelsIn(chunk.text);
    const first = levels[0];
    if (first !== undefined) open = open.filter(({ level }) => level < first);
    above.set(chunk.id, [...new Set(open.map(({ id }) => id))]);
    for (const level of levels) {
      open = [...open.filter((heading) => heading.level < level), { level, id: chunk.id }];
    }
  }
  return above;
}
