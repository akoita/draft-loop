import type { DraftArtifact } from "@draft-loop/schemas";
import type { RenderingTemplate } from "@draft-loop/schemas/rendering-template";

import { profileFromTemplate } from "./layout-profile.js";
import { pdfPageExtent } from "./pdf-document.js";

export interface TemplateFitOptions {
  /** Steps between the body sizes tried, in points; Word stores only half points. */
  readonly stepPt?: number;
  /** Lines that must stay free on the last page, for a viewer that wraps text itself. */
  readonly spareLines?: number;
}

/**
 * The template at the largest body size that adds no page to this document, from `maxBodyPt` down
 * to `bodyPt`. The headings grow with the body. A template without `maxBodyPt` keeps its size.
 */
export function fitTemplateToPages(
  artifact: DraftArtifact,
  template: RenderingTemplate,
  { stepPt = 0.25, spareLines = 0 }: TemplateFitOptions = {},
): RenderingTemplate {
  const { bodyPt, headingPt, maxBodyPt } = template.fonts;
  if (maxBodyPt === undefined) return template;
  const smallest = pdfPageExtent(artifact, profileFromTemplate(template));
  for (let size = maxBodyPt; size > bodyPt; size -= stepPt) {
    const fonts = { ...template.fonts, bodyPt: size, headingPt: headingPt + size - bodyPt };
    const candidate = { ...template, fonts };
    const profile = profileFromTemplate(candidate);
    const { pages, freePt } = pdfPageExtent(artifact, profile);
    const fits = freePt >= spareLines * profile.lineMetricsPt.body;
    if (pages < smallest.pages || (pages === smallest.pages && fits)) return candidate;
  }
  return template;
}
