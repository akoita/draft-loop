import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ApplicationRunRowView } from "./application-run-list.js";
import { chosenRunAllowsAction } from "./earlier-run.js";
import { EarlierRunNotice } from "./earlier-run-view.js";
import { applicationChosenRunText, applicationRunToOpen } from "./home-model.js";
import { createFixtureReviewState, type ReviewScreenState } from "./model.js";
import { RunComparisonView } from "./run-comparison.js";
import { runComparisonReducer } from "./run-comparison-model.js";
import { RunDraftChoice, runDraftChoiceOffered } from "./run-draft-choice.js";
import { RunSwitcher } from "./run-switcher.js";

const fixture = createFixtureReviewState();

function row(runId: string, extra: Partial<ApplicationRunRowView> = {}): ApplicationRunRowView {
  return {
    runId,
    startedAt: "2026-10-12T07:00:00.000Z",
    authorModel: "claude-opus-4-1",
    criticModel: "gpt-5",
    round: 1,
    state: "awaiting-approval",
    latest: false,
    ...extra,
  };
}

function comparisonOf(state: ReviewScreenState, otherRunId: string) {
  const chosen = runComparisonReducer(null, {
    type: "choose",
    workspaceId: state.workspaceId,
    openRunId: state.runId,
    otherRunId,
  });
  const loaded = runComparisonReducer(chosen, {
    type: "loaded",
    state: { ...state, runId: otherRunId },
  });
  if (loaded === null) throw new Error("Expected a comparison.");
  return loaded;
}

describe("Use this run's draft", () => {
  it("is offered for an earlier run, and for the latest only while another run is chosen", () => {
    const plain = [row(fixture.runId, { latest: true }), row("run-earlier")];
    expect(runDraftChoiceOffered({ latest: false, chosen: false }, plain)).toBe(true);
    expect(runDraftChoiceOffered({ latest: true, chosen: false }, plain)).toBe(false);
    const chosen = [row(fixture.runId, { latest: true }), row("run-earlier", { chosen: true })];
    expect(runDraftChoiceOffered({ latest: false, chosen: true }, chosen)).toBe(false);
    expect(runDraftChoiceOffered({ latest: true, chosen: false }, chosen)).toBe(true);
  });

  it("shows the button on the earlier side of the comparison only", () => {
    const state: ReviewScreenState = {
      ...fixture,
      applicationRuns: [row(fixture.runId, { latest: true }), row("run-earlier")],
    };
    const html = renderToStaticMarkup(
      <RunComparisonView
        comparison={comparisonOf(state, "run-earlier")}
        state={state}
        onSwap={() => undefined}
        onClose={() => undefined}
        onChooseRun={vi.fn(async () => undefined)}
      />,
    );
    expect(html.match(/Use this run&#x27;s draft/gu)).toHaveLength(1);
    expect(html).toContain('aria-label="Use Run 1&#x27;s draft"');

    const without = renderToStaticMarkup(
      <RunComparisonView
        comparison={comparisonOf(state, "run-earlier")}
        state={state}
        onSwap={() => undefined}
        onClose={() => undefined}
      />,
    );
    expect(without).not.toContain("Use this run");
  });

  it("marks the chosen side and offers the latest run back", () => {
    const state: ReviewScreenState = {
      ...fixture,
      applicationRuns: [row(fixture.runId, { latest: true }), row("run-earlier", { chosen: true })],
    };
    const html = renderToStaticMarkup(
      <RunComparisonView
        comparison={comparisonOf(state, "run-earlier")}
        state={state}
        onSwap={() => undefined}
        onClose={() => undefined}
        onChooseRun={vi.fn(async () => undefined)}
      />,
    );
    expect(html).toContain('<span class="run-switcher-chosen">chosen</span>');
    expect(html).toContain('aria-label="Use Run 2&#x27;s draft"');
    expect(html).not.toContain('aria-label="Use Run 1&#x27;s draft"');
  });

  it("confirms with an optional, bounded reason", () => {
    const html = renderToStaticMarkup(
      <RunDraftChoice
        runId="run-earlier"
        label="Run 1"
        onChoose={vi.fn(async () => undefined)}
        initiallyConfirming
      />,
    );
    expect(html).toContain(
      '<form class="use-run-draft-confirm" aria-label="Use Run 1&#x27;s draft"',
    );
    expect(html).toContain("No run is deleted");
    expect(html).toContain("Reason (optional)");
    expect(html).toContain('maxLength="500"');
    expect(html).toContain(">Use Run 1&#x27;s draft</button>");
    expect(html).toContain(">Cancel</button>");
  });
});

describe("opening the chosen run", () => {
  it("opens an application on its chosen run when that is not the latest", async () => {
    expect(applicationRunToOpen({ latestRunId: "run-2" })).toBeUndefined();
    expect(
      applicationRunToOpen({ latestRunId: "run-2", chosenRun: { runId: "run-2", runNumber: 2 } }),
    ).toBeUndefined();
    const chosen = { latestRunId: "run-2", chosenRun: { runId: "run-1", runNumber: 1 } };
    expect(applicationRunToOpen(chosen)).toBe("run-1");
  });
});

describe("the chosen run's marks", () => {
  it("says chosen in the run switcher", () => {
    const html = renderToStaticMarkup(
      <RunSwitcher
        runs={[row(fixture.runId, { latest: true }), row("run-earlier", { chosen: true })]}
        viewedRunId={fixture.runId}
        onOpenRun={() => undefined}
        initiallyOpen
      />,
    );
    expect(html.match(/run-switcher-chosen">chosen</gu)).toHaveLength(1);
  });

  it("says which run Home uses, only when it is not the latest", () => {
    expect(applicationChosenRunText({ latestRunId: "run-3" })).toBeNull();
    expect(
      applicationChosenRunText({
        latestRunId: "run-3",
        chosenRun: { runId: "run-3", runNumber: 3 },
      }),
    ).toBeNull();
    expect(
      applicationChosenRunText({
        latestRunId: "run-3",
        chosenRun: { runId: "run-2", runNumber: 2 },
      }),
    ).toBe("Using Run 2");
  });

  it("tells the chosen earlier run apart in the review notice", () => {
    const html = renderToStaticMarkup(
      <EarlierRunNotice
        earlierRun={{ latestRunId: "run-3", chosen: true }}
        onBackToLatest={() => undefined}
      />,
    );
    expect(html).toContain("Using this earlier run&#x27;s draft.");
    expect(html).toContain("Approve and export it here");
  });

  it("lets the chosen run take approval, export and finding decisions only", () => {
    for (const type of ["approve", "export", "finding-decision", "start"] as const) {
      expect(chosenRunAllowsAction(type)).toBe(true);
    }
    for (const type of ["request-revision", "edit-block", "resume", "pause", "stop"] as const) {
      expect(chosenRunAllowsAction(type)).toBe(false);
    }
  });
});
