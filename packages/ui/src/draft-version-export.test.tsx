import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DraftVersionActions } from "./draft-version-actions.js";
import { draftVersionExport, draftVersionFileName } from "./draft-version-export.js";
import { createFixtureReviewState } from "./model.js";
import { ReviewWorkspace } from "./review.js";

const state = createFixtureReviewState();
const madeAt = "2026-12-04T03:00:00.000Z";

describe("draft version export", () => {
  it("stamps the copy as a draft that is not approved, with the run and the moment", () => {
    const markdown = draftVersionExport({
      artifact: state.artifact,
      runId: "run-1",
      format: "markdown",
      madeAt,
    });
    expect(markdown.split("\n")[0]).toBe(
      `> Draft v${state.artifact.version}, not approved. Run run-1, copied at ${madeAt}.`,
    );
    for (const section of state.artifact.sections)
      expect(markdown).toContain(`## ${section.title}`);
    const text = draftVersionExport({
      artifact: state.artifact,
      runId: "run-1",
      format: "text",
      madeAt,
    });
    expect(text.startsWith(`Draft v${state.artifact.version}, not approved.`)).toBe(true);
    expect(text).not.toContain("## ");
  });

  it("uses unsaved text only when asked", () => {
    const first = state.artifact.sections[0]?.blocks[0];
    expect(first).toBeDefined();
    const withEdits = draftVersionExport({
      artifact: state.artifact,
      runId: "run-1",
      format: "text",
      madeAt,
      blockText: (id, saved) => (id === first?.id ? "Typed but not saved" : saved),
    });
    expect(withEdits).toContain("Typed but not saved");
    const without = draftVersionExport({
      artifact: state.artifact,
      runId: "run-1",
      format: "text",
      madeAt,
    });
    expect(without).not.toContain("Typed but not saved");
  });

  it("names the file by run, version and format", () => {
    expect(draftVersionFileName("run-1", 2, "markdown")).toBe("draft-run-1-v2.md");
    expect(draftVersionFileName("run-1", 2, "text")).toBe("draft-run-1-v2.txt");
  });

  it("offers the unsaved-edits box only for the draft being edited", () => {
    const plain = renderToStaticMarkup(
      <DraftVersionActions artifact={state.artifact} runId="run-1" />,
    );
    expect(plain).toContain(`Copy or download v${state.artifact.version}`);
    expect(plain).not.toContain("With my unsaved edits");
    const editing = renderToStaticMarkup(
      <DraftVersionActions
        artifact={state.artifact}
        runId="run-1"
        unsavedText={(_, saved) => saved}
      />,
    );
    expect(editing).toContain("With my unsaved edits");
  });

  it("appears above the draft on the review screen", () => {
    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);
    expect(html).toContain("draft-version-actions");
  });
});
