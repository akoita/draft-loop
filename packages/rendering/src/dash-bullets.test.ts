import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import {
  inspectControlledDocument,
  pdfPageCount,
  readPdfTextRuns,
  renderArtifact,
  validateAtsExtractability,
} from "./index.js";
import { profileFromTemplate } from "./layout-profile.js";
import { pdfPageExtent, pdfSplitRoles } from "./pdf-document.js";
import { renderPrintHtml } from "./print-html.js";
import { splitRoleLinks } from "./role-header.js";
import { fixtureGeneratedAt, sectionOf } from "./synthetic-cv.fixture.js";
import { fitTemplateToPages } from "./template-fit.js";
import { getRenderingTemplate } from "./templates.js";

const sentence =
  "Rebuilt the invented parcel tracker for a fictional courier, with staged rollouts and alerts";

/** A fictional CV of `jobs` jobs with four bullets each; `repeat` sets the bullets' length. */
function cv(jobs: number, repeat: number): DraftArtifact {
  const blocks = Array.from({ length: jobs }, (_, job) => [
    {
      type: "paragraph" as const,
      text: `Sample Works ${job} | Engineer | Jan 2020 to Mar 2021, Sample City`,
    },
    { type: "paragraph" as const, text: `Team ${job} of a fictional courier.` },
    ...Array.from({ length: 4 }, (_, bullet) => ({
      type: "bullet" as const,
      text: `Item ${job}-${bullet}: ${Array.from({ length: repeat }, () => sentence).join(", ")}.`,
    })),
  ]).flat();
  return {
    schemaVersion: 1,
    id: "artifact-dash",
    version: 1,
    parentVersionId: null,
    createdAt: fixtureGeneratedAt,
    language: "en",
    sections: [
      sectionOf("header", "header", 0, [{ type: "paragraph", text: "Robin Placeholder" }]),
      sectionOf("experience", "experience", 1, blocks),
      sectionOf("projects", "projects", 2, [
        { type: "paragraph", text: "Parcel Map | Demo map | github.com/example/parcel-map" },
        { type: "bullet", text: "Draws invented parcels on a map." },
        { type: "paragraph", text: "Two smaller demos are listed on request." },
      ]),
    ],
    claims: [],
    decisions: [],
  };
}

const options = {
  generatedAt: fixtureGeneratedAt,
  allowUnbackedClaims: true,
  templateId: "modern",
};

interface PlacedRun {
  readonly text: string;
  readonly font: string;
  readonly marked: string | null;
  readonly line: string;
  readonly x: number;
  readonly y: number;
  readonly page: number;
}

/** The runs in drawing order with their place; a run higher than the one before opens a page. */
function placedRuns(content: Uint8Array): readonly PlacedRun[] {
  let page = 1;
  let lastY = Number.POSITIVE_INFINITY;
  return readPdfTextRuns(content).map((run) => {
    const [, x, y] = /1 0 0 1 ([-0-9.]+) ([-0-9.]+) Tm/u.exec(run.line) ?? [];
    if (Number(y) > lastY + 1) page += 1;
    lastY = Number(y);
    return { ...run, x: Number(x), y: Number(y), page };
  });
}

const accent = "0.0588 0.4314 0.3608 rg";

describe.each([
  ["short bullets", cv(6, 2)],
  ["long bullets", cv(6, 4)],
])("Modern's light dashes with %s", (_, artifact) => {
  const rendered = renderArtifact(artifact, "pdf", options);
  const runs = placedRuns(rendered.content);
  const markers = runs.filter((run) => run.text === "- ");

  it("draws an accent dash and starts every line of a bullet at one indent", () => {
    expect(markers).toHaveLength(25);
    const left = runs[0]?.x ?? 0;
    for (const marker of markers) {
      expect(marker.x).toBeCloseTo(left + 2, 2);
      expect(marker.line).toContain(accent);
    }
    const label = runs.findIndex((run) => run.text === "Item 0-0:");
    expect(runs[label]?.x).toBeCloseTo(left + 11, 2);
    expect(runs[label + 2]?.x).toBeCloseTo(left + 11, 2);
  });

  it("never splits a bullet, and never leaves a job header without its first bullet", () => {
    expect(new Set(runs.map((run) => run.page)).size).toBeGreaterThan(1);
    runs.forEach((run, index) => {
      if (run.text === "- ") {
        const next = runs.findIndex(
          (other, at) =>
            at > index && (other.text === "- " || other.font !== "F1") && at > index + 1,
        );
        const lines = runs.slice(index, next === -1 ? undefined : next);
        expect(new Set(lines.map((line) => line.page)).size).toBe(1);
      }
      if (run.text.startsWith("Sample Works")) {
        const firstBullet = runs.slice(index).find((other) => other.text === "- ");
        expect(firstBullet?.page).toBe(run.page);
      }
    });
  });

  it("leaves no line of a bullet with a single word", () => {
    const body = runs.filter((run) => run.font === "F1" && run.x > (runs[0]?.x ?? 0) + 10);
    expect(body.filter((run) => !run.text.includes(" "))).toEqual([]);
  });

  it("reads back as the artifact's own blocks in PDF and Word", () => {
    for (const format of ["pdf", "docx"] as const) {
      const document = renderArtifact(artifact, format, options);
      const classic = renderArtifact(artifact, format, { ...options, templateId: "classic" });
      const observation = inspectControlledDocument(document);
      expect(observation.clippedText).toBe(false);
      expect(observation.recoveredVisibleContentChecksum).toBe(
        inspectControlledDocument(classic).recoveredVisibleContentChecksum,
      );
      expect(validateAtsExtractability(document, artifact).passed).toBe(true);
    }
  });
});

describe("Modern's role headers and paragraphs", () => {
  const artifact = cv(1, 1);
  const runs = placedRuns(renderArtifact(artifact, "pdf", options).content);

  it("draws a dated header and its date bold in the accent", () => {
    const title = runs.find((run) => run.text === "Sample Works 0 | Engineer");
    const date = runs.find((run) => run.text === "Jan 2020 to Mar 2021, Sample City");
    for (const run of [title, date]) {
      expect(run?.font).toBe("F3");
      expect(run?.line).toContain(accent);
    }
    expect(date?.marked).toBe("DLDate");
  });

  it("draws an undated header near black with its link light, in every format", () => {
    const title = runs.find((run) => run.text === "Parcel Map | Demo map");
    const link = runs.find((run) => run.marked === "DLLinks");
    expect(title?.line).not.toContain(accent);
    expect(link?.text).toBe(" | github.com/example/parcel-map");
    expect(link?.font).toBe("F1");
    expect(renderPrintHtml(artifact, { templateId: "modern" })).toContain(
      '<span>Parcel Map | Demo map<span class="links"> | github.com/example/parcel-map</span></span>',
    );
  });

  it("sets a paragraph apart from the bullets above it", () => {
    const bullet = runs.find((run) => run.text === "Draws invented parcels on a map.");
    const after = runs.find((run) => run.text === "Two smaller demos are listed on request.");
    // One 10 pt line, 1 pt after the bullet and the 6 pt a role header also gets.
    expect((bullet?.y ?? 0) - (after?.y ?? 0)).toBeCloseTo(12.2 + 1 + 6, 1);
  });

  it("tells a link from a technology name", () => {
    expect(splitRoleLinks("Demo | example.com | github.com/a/b")?.links).toBe(
      " | example.com | github.com/a/b",
    );
    expect(splitRoleLinks("Demo | Node.js | ASP.NET")).toBeNull();
    expect(splitRoleLinks("Demo | example.com | Jan 2020 to Mar 2021")).toBeNull();
  });
});

describe("fitting the body size to the pages", () => {
  const modern = getRenderingTemplate("modern");
  const pages = (artifact: DraftArtifact): number =>
    pdfPageCount(renderArtifact(artifact, "pdf", options).content) ?? 0;

  it("uses 10 pt when there is room, and never adds a page to use it", () => {
    expect(fitTemplateToPages(cv(1, 1), modern).fonts.bodyPt).toBe(10);
    for (let jobs = 2; jobs <= 12; jobs += 1) {
      const artifact = cv(jobs, 3);
      const { bodyPt, headingPt } = fitTemplateToPages(artifact, modern).fonts;
      expect(headingPt - bodyPt).toBe(modern.fonts.headingPt - modern.fonts.bodyPt);
      expect(pages(artifact)).toBe(pdfPageExtent(artifact, profileFromTemplate(modern)).pages);
    }
  });

  it("gives up to half a point to keep a job whole, and never a page", () => {
    let rescued = 0;
    for (let jobs = 3; jobs <= 12; jobs += 1) {
      for (const repeat of [1, 2, 3]) {
        const artifact = cv(jobs, repeat);
        const largest = fitTemplateToPages(artifact, modern, { wholeRoles: false });
        const chosen = fitTemplateToPages(artifact, modern);
        const [before, after] = [largest, chosen].map((template) =>
          pdfSplitRoles(artifact, profileFromTemplate(template)),
        );
        expect(largest.fonts.bodyPt - chosen.fonts.bodyPt).toBeLessThanOrEqual(0.5);
        // A size is given up only when it leaves no job split.
        if (chosen.fonts.bodyPt < largest.fonts.bodyPt) expect(after).toBe(0);
        if ((before ?? 0) > 0 && after === 0) rescued += 1;
        expect(pages(artifact)).toBe(pdfPageExtent(artifact, profileFromTemplate(largest)).pages);
      }
    }
    expect(rescued).toBeGreaterThan(0);
  });

  it("keeps Classic and Compact at their own size", () => {
    for (const id of ["classic", "compact"]) {
      const template = getRenderingTemplate(id);
      expect(fitTemplateToPages(cv(1, 1), template)).toBe(template);
    }
  });
});
