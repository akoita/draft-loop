import type { DraftArtifact } from "@draft-loop/schemas";
import type { RenderingTemplate } from "@draft-loop/schemas/rendering-template";

import { profileFromTemplate } from "./layout-profile.js";
import { pdfPageExtent, pdfSplitRoles } from "./pdf-document.js";

export interface TemplateFitOptions {
  /** Steps between the body sizes tried, in points; Word stores only half points. */
  readonly stepPt?: number;
  /** Lines that must stay free on the last page, for a viewer that wraps text itself. */
  readonly spareLines?: number;
  /** False where another program breaks the pages, so a size given up for them buys nothing. */
  readonly wholeRoles?: boolean;
}

const atBodySize = (template: RenderingTemplate, size: number): RenderingTemplate => {
  const { bodyPt, headingPt } = template.fonts;
  return {
    ...template,
    fonts: { ...template.fonts, bodyPt: size, headingPt: headingPt + size - bodyPt },
  };
};

/**
 * The body size a document prints at, how many jobs run over a page break there, and how many
 * lines pass its target pages at `wantedPt`. No line passes when it prints at that size already, or
 * when its template has only one size. `linesFree` are the empty lines at the end of its target pages.
 */
export function printSize(
  artifact: DraftArtifact,
  template: RenderingTemplate,
  wantedPt: number,
): {
  readonly bodyPt: number;
  readonly linesOver: number;
  readonly splitRoles: number;
  readonly linesFree: number;
} {
  const printed = fitTemplateToPages(artifact, template);
  const { bodyPt } = printed.fonts;
  const printedProfile = profileFromTemplate(printed);
  const splitRoles = pdfSplitRoles(artifact, printedProfile);
  const extent = pdfPageExtent(artifact, printedProfile);
  const linesFree =
    extent.pages === template.page.targetPages
      ? Math.max(0, Math.floor(extent.freePt / printedProfile.lineMetricsPt.body))
      : 0;
  const { maxBodyPt } = template.fonts;
  if (maxBodyPt === undefined || bodyPt >= Math.min(wantedPt, maxBodyPt)) {
    return { bodyPt, linesOver: 0, splitRoles, linesFree };
  }
  const profile = profileFromTemplate(atBodySize(template, Math.min(wantedPt, maxBodyPt)));
  const { pages, freePt } = pdfPageExtent(artifact, profile);
  const { top, bottom } = profile.marginsMm;
  const pagePt = ((profile.pageHeightMm - top - bottom) * 72) / 25.4;
  const overPt = (pages - template.page.targetPages) * pagePt - freePt;
  const linesOver = Math.max(0, Math.ceil(overPt / profile.lineMetricsPt.body));
  return { bodyPt, linesOver, splitRoles, linesFree };
}

/** The smallest body size that reads with ease on paper. */
export const comfortableBodyPt = 9.5;

/** The body size a document may give up to keep its jobs whole, never below the size above. */
const wholeRolesPt = 0.5;

/** The template at the first smaller size, down to `leastPt`, that splits no job; else as it is. */
function withWholeRoles(
  artifact: DraftArtifact,
  template: RenderingTemplate,
  leastPt: number,
  stepPt: number,
): RenderingTemplate {
  for (let size = template.fonts.bodyPt; size >= leastPt; size -= stepPt) {
    const candidate = atBodySize(template, size);
    if (pdfSplitRoles(artifact, profileFromTemplate(candidate)) === 0) return candidate;
  }
  return template;
}

/**
 * The template at the largest body size that adds no page to this document, from `maxBodyPt` down
 * to `bodyPt`. The headings grow with the body. A template without `maxBodyPt` keeps its size.
 * Up to half a point of that size is given up when it keeps every job whole on a page and the
 * text still reads with ease.
 */
export function fitTemplateToPages(
  artifact: DraftArtifact,
  template: RenderingTemplate,
  { stepPt = 0.25, spareLines = 0, wholeRoles = true }: TemplateFitOptions = {},
): RenderingTemplate {
  const { bodyPt, maxBodyPt } = template.fonts;
  if (maxBodyPt === undefined) return template;
  const smallest = pdfPageExtent(artifact, profileFromTemplate(template));
  for (let size = maxBodyPt; size > bodyPt; size -= stepPt) {
    const candidate = atBodySize(template, size);
    const profile = profileFromTemplate(candidate);
    const { pages, freePt } = pdfPageExtent(artifact, profile);
    const fits = freePt >= spareLines * profile.lineMetricsPt.body;
    if (pages < smallest.pages || (pages === smallest.pages && fits)) {
      return wholeRoles
        ? withWholeRoles(
            artifact,
            candidate,
            Math.max(Math.min(size, comfortableBodyPt), size - wholeRolesPt),
            stepPt,
          )
        : candidate;
    }
  }
  return template;
}
