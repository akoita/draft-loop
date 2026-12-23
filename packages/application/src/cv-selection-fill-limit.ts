import type { DraftArtifact } from "@draft-loop/schemas";

/*
 * A role reads badly past six bullets in a row, and the writer cannot edit a line the app adds,
 * so a long series the fill builds stays through every revision (#3983). The fill therefore stops
 * adding should-include lines to a series that holds six bullets. A must-include line is always
 * added: leaving it out would block the review.
 */

/** The most bullets a series may hold for the app to add a should-include line to it. */
export const maximumBulletsPerSeries = 6;

type Block = DraftArtifact["sections"][number]["blocks"][number];

/** How many bullets in a row end at this block of the draft; 0 when it is not a bullet. */
export function bulletSeriesEndingAt(sections: DraftArtifact["sections"], block: Block): number {
  for (const section of sections) {
    const index = section.blocks.indexOf(block);
    if (index < 0) continue;
    let count = 0;
    for (let at = index; at >= 0 && section.blocks[at]?.type === "bullet"; at -= 1) count += 1;
    return count;
  }
  return 0;
}

/*
 * A full series still takes a further fact of the same project or role on a line the app wrote
 * there (#4017): several short facts of one subject fit on one line. A shared line holds at most
 * three entries and stays short enough to read as one bullet.
 */

const maximumEntriesPerLine = 3;
const maximumSharedLineWords = 45;

interface LineEntry {
  readonly subjectId?: string | undefined;
  readonly action: { readonly value: string };
}

const wordCount = (text: string) => text.trim().split(/\s+/u).filter(Boolean).length;

/** The queued line of the app that can take this entry too, if any: same subject, still short. */
export function sharedLine<Entry extends LineEntry>(
  queued: readonly Entry[][],
  fill: Entry,
): Entry[] | undefined {
  if (fill.subjectId === undefined) return undefined;
  return queued.find(
    (line) =>
      line.length < maximumEntriesPerLine &&
      line.every(({ subjectId }) => subjectId === fill.subjectId) &&
      [...line, fill].reduce((sum, { action }) => sum + wordCount(action.value), 0) <=
        maximumSharedLineWords,
  );
}

/** One line from its entries' sentences, each closed with a full stop when it shares the line. */
export function sharedLineText(texts: readonly string[]): string {
  if (texts.length === 1) return texts[0] as string;
  return texts.map((text) => (/[.!?]$/u.test(text) ? text : `${text}.`)).join(" ");
}
