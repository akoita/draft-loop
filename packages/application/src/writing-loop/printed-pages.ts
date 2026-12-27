import { readPdfTextRuns, renderArtifact } from "@draft-loop/rendering";
import type { DraftArtifact } from "@draft-loop/schemas";

import { defaultExportTemplateId } from "../export-document.js";

/*
 * The CV as it prints (#4221): the lines of text on each page of the default export, so a
 * reviewer sees what a recruiter sees first, where the page breaks and how full the last page is.
 */

type PageTarget = Parameters<typeof defaultExportTemplateId>[0];

/** Runs drawn on one line of print differ by less than this, in points. */
const sameLinePt = 1;

/** The height a run is drawn at, from its text matrix. */
const heightOf = (line: string): number | undefined => {
  const matrix = /(-?[\d.]+) Tm\b/u.exec(line)?.[1];
  return matrix === undefined ? undefined : Number(matrix);
};

/** Two runs of one line, such as a role and its dates, with the gap between them as a space. */
const joined = (left: string, right: string) =>
  /\s$/u.test(left) || /^\s/u.test(right) ? left + right : `${left} ${right}`;

/** The printed lines of each page; empty when the CV cannot be rendered. */
export function printedPages(
  artifact: DraftArtifact,
  pageTarget: PageTarget,
): readonly (readonly string[])[] {
  let content: Uint8Array;
  try {
    ({ content } = renderArtifact(artifact, "pdf", {
      templateId: defaultExportTemplateId(pageTarget),
      allowUnbackedClaims: true,
    }));
  } catch {
    return [];
  }
  const pages: string[][] = [];
  let last = Number.NEGATIVE_INFINITY;
  for (const { text, actualText, line } of readPdfTextRuns(content)) {
    const height = heightOf(line) ?? last;
    const shown = actualText ?? text;
    const page = pages.at(-1);
    // Print goes down a page, so a run drawn higher than the one before opens the next page.
    if (page === undefined || height > last + sameLinePt) pages.push([shown]);
    else if (last - height < sameLinePt) page.push(joined(page.pop() ?? "", shown));
    else page.push(shown);
    last = height;
  }
  return pages;
}
