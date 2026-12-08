import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DisplayPreferenceProvider } from "./display-preference.js";
import { createFixtureReviewState } from "./model.js";
import { ReviewWorkspace } from "./review.js";

function guided(state: ReturnType<typeof createFixtureReviewState>): string {
  return renderToStaticMarkup(
    <DisplayPreferenceProvider value={{ preference: { mode: "guided", guideHidden: false } }}>
      <ReviewWorkspace state={state} onAction={() => undefined} />
    </DisplayPreferenceProvider>,
  );
}

describe("the review screen's guided hint", () => {
  const hint = "Accept or reject each one, then select Approve artifact.";

  it("asks to read the draft when there is one", () => {
    expect(guided(createFixtureReviewState())).toContain(hint);
  });

  it("says nothing about reading a draft when the run has none", () => {
    const fixture = createFixtureReviewState();
    const empty = { ...fixture, artifact: { ...fixture.artifact, version: 0 } };
    expect(guided(empty)).not.toContain(hint);
  });

  it("turns to the export once the draft is approved", () => {
    const fixture = createFixtureReviewState();
    const approved = guided({ ...fixture, approval: "approved" as const });
    expect(approved).not.toContain(hint);
    expect(approved).toContain("This CV is approved. Pick a template, then export it");
  });

  it("waits while the review is still running", () => {
    const fixture = createFixtureReviewState();
    const running = { ...fixture, execution: { ...fixture.execution, status: "running" as const } };
    expect(guided(running)).not.toContain(hint);
  });

  it("offers a new review on the application once the CV is approved, naming its models", () => {
    const fixture = createFixtureReviewState();
    const approved = guided({
      ...fixture,
      approval: "approved" as const,
      state: "exported" as const,
    });
    expect(approved).toContain("Start a new review");
    expect(approved).toMatch(/Uses [^<]+ → [^<]+\. Your approved CV and its export are kept\./u);
    expect(guided(fixture)).not.toContain("Your approved CV and its export are kept.");
  });

  it("offers a new review when the run waits for approval with a version nobody checked", () => {
    const fixture = createFixtureReviewState();
    const unchecked = guided({
      ...fixture,
      state: "awaiting-approval" as const,
      reviewComplete: false,
    });
    expect(unchecked).toContain("Start a new review");
    expect(unchecked).toMatch(/The review ended before version \d+ was checked/u);
    const checked = guided({ ...fixture, state: "awaiting-approval" as const });
    expect(checked).not.toContain("this run stays in the history");
  });
});
