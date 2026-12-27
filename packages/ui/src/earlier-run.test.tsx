import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ApplicationRunRowView } from "./application-run-list.js";
import { earlierRunAllowsAction } from "./earlier-run.js";
import { createFixtureReviewState, type ReviewScreenState } from "./model.js";
import { ReviewWorkspace } from "./review.js";

const latest: ApplicationRunRowView = {
  runId: "run-b",
  startedAt: "2026-10-14T09:30:00.000Z",
  authorModel: "claude-opus-4-1",
  criticModel: "gpt-5",
  round: 2,
  state: "awaiting-approval",
  latest: true,
};
const earlier: ApplicationRunRowView = {
  runId: "run-a",
  startedAt: "2026-10-13T08:00:00.000Z",
  authorModel: "claude-opus-4-1",
  criticModel: "gpt-5",
  round: 1,
  state: "stopped",
  latest: false,
};

describe("the earlier-run marker", () => {
  it("allows only the actions that change no run", () => {
    expect(earlierRunAllowsAction("start")).toBe(true);
    expect(earlierRunAllowsAction("set-autopilot")).toBe(true);
    expect(earlierRunAllowsAction("acknowledge-provider-transmission")).toBe(true);
    for (const type of [
      "finding-decision",
      "edit-block",
      "approve",
      "export",
      "resume",
      "stop",
      "request-revision",
      "recover-to-review",
      "recover-round-limit",
    ] as const) {
      expect(earlierRunAllowsAction(type)).toBe(false);
    }
  });
});

function render(extra: Partial<ReviewScreenState>, onOpenRun?: (runId: string | null) => void) {
  const state: ReviewScreenState = { ...createFixtureReviewState(), ...extra };
  return renderToStaticMarkup(
    <ReviewWorkspace
      state={state}
      onAction={() => undefined}
      {...(onOpenRun === undefined ? {} : { onOpenRun })}
    />,
  );
}

const decisionButton = /<button[^>]*>(?:Accept|Reject|Defer|Override)<\/button>/gu;

describe("an earlier run in the review", () => {
  const onOpenRun = () => undefined;
  const viewingEarlier = (state: ReviewScreenState) => ({
    runId: state.runId,
    applicationRuns: [{ ...latest }, { ...earlier, runId: state.runId }],
    earlierRun: { latestRunId: latest.runId },
  });

  it("says it is an earlier run and leads back to the latest run", () => {
    const html = render(viewingEarlier(createFixtureReviewState()), onOpenRun);
    expect(html).toContain('aria-label="earlier run"');
    expect(html).toContain("Viewing an earlier run.</strong> Changes are made on the latest run.");
    expect(html).toContain(">Back to latest run</button>");
  });

  it("hides or disables every control that would change the run", () => {
    const fixture = createFixtureReviewState();
    const latestHtml = render({ applicationRuns: [{ ...latest, runId: fixture.runId }] });
    const html = render(viewingEarlier(fixture), onOpenRun);

    // The latest run's review offers the changes this test expects to see locked.
    expect(latestHtml).toContain('class="block-open" type="button" aria-label="Edit');
    expect(latestHtml.match(decisionButton)).toHaveLength(8);
    expect(latestHtml).toContain(">Resume review</button>");
    // The fixture is paused, so the footer offers Resume in place of the approval actions.
    expect(latestHtml).toContain('aria-label="current round"');

    expect(html.match(/<button class="block-open"[^>]*>/gu)).toEqual([
      expect.stringContaining('hidden=""'),
      expect.stringContaining('hidden=""'),
    ]);
    expect(html).toContain('aria-label="approval actions" hidden="">');
    // Every Accept, Reject, Defer and Override, in the margin and in the queue, is disabled.
    const decisionButtons = html.match(decisionButton) ?? [];
    expect(decisionButtons).toHaveLength(8);
    for (const button of decisionButtons) expect(button).toContain('disabled=""');
    expect(latestHtml).toContain("redline · editable</span>");
    expect(html).toContain("redline · read-only</span>");
    expect(html).toContain("This run is read-only.");
    expect(html).not.toContain(">Start a new review</button>");
    expect(html).not.toContain(">Resume review</button>");
    expect(html).not.toContain('aria-label="current round"');
    expect(html).not.toContain("Stop review</button>");
  });

  it("leaves the latest run's review unchanged", () => {
    const before = render({});
    expect(render({ earlierRun: null })).toBe(before);
    expect(before).not.toContain("Viewing an earlier run");
  });

  it("marks the earlier run in the header's run switcher", () => {
    const fixture = createFixtureReviewState();
    const html = render(viewingEarlier(fixture), onOpenRun);
    expect(html).toContain('aria-haspopup="menu" aria-expanded="false"');
    expect(html).toContain('aria-label="Run 1 of 2"');
    const checked = html.match(
      /role="menuitemradio" aria-checked="true"[^>]*>.*?<strong>Run \d<\/strong>/u,
    );
    expect(checked?.[0]).toContain("<strong>Run 1</strong>");
    // The side panel no longer lists the runs.
    expect(html).not.toContain('aria-label="application runs"');
  });
});
