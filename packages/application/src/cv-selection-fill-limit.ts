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
