import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DisplayPreferenceProvider } from "./display-preference.js";
import { createFixtureReviewState, type ReviewScreenState } from "./model.js";
import { ReviewWorkspace } from "./review.js";
import { reviewStatus, shownQueueFilters } from "./review-status.js";

const fixture = createFixtureReviewState();
const filters = [{ id: "needs-action" }, { id: "blocking" }, { id: "resolved" }];

function render(state: ReviewScreenState, mode: "standard" | "everything"): string {
  return renderToStaticMarkup(
    <DisplayPreferenceProvider value={{ preference: { mode, guideHidden: false } }}>
      <ReviewWorkspace state={state} onAction={() => undefined} />
    </DisplayPreferenceProvider>,
  );
}

const exported: ReviewScreenState = {
  ...fixture,
  state: "exported",
  approval: "approved",
  reviewComplete: true,
  exportPath: "Example-CV.pdf",
  findings: [],
};

describe("the review's status", () => {
  it("names each state in plain words", () => {
    expect(reviewStatus("awaiting-approval")).toEqual({
      label: "Needs your OK",
      tone: "attention",
    });
    expect(reviewStatus("revising").label).toBe("Review running");
    expect(reviewStatus("budget-exhausted").label).toBe("Stopped");
    expect(reviewStatus("exported")).toEqual({ label: "Exported", tone: "ready" });
  });
});

describe("a review with nothing left to decide", () => {
  const waiting: ReviewScreenState = {
    ...fixture,
    state: "awaiting-approval",
    approval: "pending",
    reviewComplete: true,
  };

  it("asks for the approval and for no decision", () => {
    const html = render({ ...waiting, findings: [] }, "standard");
    expect(html).toContain("Your CV is ready to send");
    expect(html).toContain("Ready to approve");
    expect(html).toContain("Your turn: read your CV, then approve");
    expect(html).not.toContain("Needs your OK");
  });

  it("still asks for an OK while a blocking point is open", () => {
    const point = { ...fixture.findings[0], severity: "error", decision: "pending" };
    const html = render(
      { ...waiting, findings: [point] as ReviewScreenState["findings"] },
      "standard",
    );
    expect(html).toContain("Needs your OK");
    expect(html).not.toContain("Ready to approve");
  });
});

describe("the queue filters worth showing", () => {
  const counts: Record<string, number> = { "needs-action": 1, blocking: 0, resolved: 2 };
  const shown = (everything: boolean, decisions: ("pending" | "accepted")[]) =>
    shownQueueFilters(
      filters,
      (filter) => counts[filter.id] ?? 0,
      "needs-action",
      everything,
      decisions.map((decision) => ({ decision })),
    ).map((filter) => filter.id);

  it("leaves out the empty ones, and all of them when there is one open point or none", () => {
    expect(shown(false, ["pending", "accepted", "accepted"])).toEqual(["needs-action", "resolved"]);
    expect(shown(false, ["pending"])).toEqual([]);
    expect(shown(false, [])).toEqual([]);
  });

  it("keeps a decided point in reach, and every filter with everything shown", () => {
    expect(shown(false, ["accepted"])).toEqual(["needs-action", "resolved"]);
    expect(shown(true, [])).toEqual(["needs-action", "blocking", "resolved"]);
  });
});

describe("an approved CV", () => {
  it("puts the PDF download first in the panel, before the findings", () => {
    const html = render(exported, "standard");
    expect(html).toContain("Download PDF<kbd>");
    expect(html.indexOf("Download your CV</h2>")).toBeLessThan(html.indexOf("side-scroll"));
    expect(html).toMatch(/<section hidden=""[^>]*class="validation-banner/u);
  });

  it("keeps Markdown first and the run's details in view with everything shown", () => {
    const html = render(exported, "everything");
    expect(html).toContain("Download Markdown<kbd>");
    expect(html).toContain('class="retrieval-strip"');
    expect(html).not.toMatch(/<section hidden=""[^>]*class="validation-banner/u);
  });
});
