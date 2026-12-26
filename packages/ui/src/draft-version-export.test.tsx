import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DisplayPreferenceProvider } from "./display-preference.js";

import { DraftVersionActions } from "./draft-version-actions.js";
import { draftVersionExport, draftVersionFileName } from "./draft-version-export.js";
import { HostPanelsContext } from "./host-panels.js";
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
    expect(plain).toContain(`aria-label="Copy v${state.artifact.version} as Markdown"`);
    expect(plain).toContain(`aria-label="Download v${state.artifact.version} as Markdown"`);
    expect(plain).toContain("Copy as plain text");
    expect(plain).not.toContain("Include my unsaved edits");
    const editing = renderToStaticMarkup(
      <DraftVersionActions
        artifact={state.artifact}
        runId="run-1"
        unsavedText={(_, saved) => saved}
      />,
    );
    expect(editing).toContain("Include my unsaved edits");
  });

  it("sits in the draft's toolbar, or in its column's header with everything shown, not in its own row above the draft", () => {
    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);
    expect(html).toMatch(/class="doc-toolbar-actions">.*?class="draft-version-actions"/s);
    expect(html.match(/class="draft-version-actions"/gu)).toHaveLength(1);
    const everything = renderToStaticMarkup(
      <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
        <ReviewWorkspace state={state} onAction={() => undefined} />
      </DisplayPreferenceProvider>,
    );
    expect(everything).toMatch(/class="pane-heading-end">.*?class="draft-version-actions"/s);
    expect(everything.match(/class="draft-version-actions"/gu)).toHaveLength(1);
    expect(html).not.toMatch(/doc-toolbar-note">[^<]*Copy or download/);
  });

  it("keeps the edit note out of the toolbar until the person edits", () => {
    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);
    expect(html).not.toContain("Edits you make here are applied when you approve");
  });
});

describe("the host's sharing control", () => {
  const host = { reviewShare: ({ version }: { version: number }) => <i>share v{version}</i> };
  const actions = (current: boolean) =>
    renderToStaticMarkup(
      <HostPanelsContext value={host}>
        <DraftVersionActions artifact={state.artifact} runId="run-1" current={current} />
      </HostPanelsContext>,
    );

  it("sits on the draft under review only, and nowhere without a host that shares", () => {
    expect(actions(true)).toContain(`share v${state.artifact.version}`);
    expect(actions(false)).not.toContain("share v");
    expect(
      renderToStaticMarkup(<DraftVersionActions artifact={state.artifact} runId="run-1" current />),
    ).not.toContain("share v");
  });
});
