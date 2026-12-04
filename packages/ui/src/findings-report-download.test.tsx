import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { FindingsReportDownload, findingsReportChoices } from "./findings-report-download.js";

describe("Download report", () => {
  it("offers Markdown, CSV and JSON in a disclosure", () => {
    const markup = renderToStaticMarkup(
      <FindingsReportDownload runId="run-1" onDownload={async () => undefined} />,
    );
    expect(markup).toContain("<details");
    expect(markup).toContain("Download report");
    expect(markup).not.toContain('role="menu"');
    expect(findingsReportChoices().map(({ format }) => format)).toEqual([
      "markdown",
      "csv",
      "json",
      "zip",
    ]);
    for (const label of ["Markdown", "CSV", "JSON"]) expect(markup).toContain(label);
  });
});

describe("Download report on the Findings tab", () => {
  it("shows only when the host can save the report", async () => {
    const { createFixtureReviewState } = await import("./model.js");
    const { ReviewWorkspace } = await import("./review.js");
    const state = createFixtureReviewState();
    const without = renderToStaticMarkup(
      <ReviewWorkspace state={state} onAction={() => undefined} />,
    );
    expect(without).not.toContain("findings-report-download");
    const offered = renderToStaticMarkup(
      <ReviewWorkspace
        state={state}
        onAction={() => undefined}
        onDownloadFindingsReport={async () => undefined}
      />,
    );
    expect(offered).toContain("findings-report-download");
  });
});
