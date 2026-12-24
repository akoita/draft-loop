import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createFixtureReviewState } from "./model.js";
import { WritingProgress } from "./writing-progress.js";
import { writingSteps } from "./writing-progress-model.js";

const fixture = createFixtureReviewState();

function steps(state: typeof fixture.state, round = 1, status = "running" as const) {
  return writingSteps({
    ...fixture,
    state,
    round,
    execution: { ...fixture.execution, status },
  });
}

const outline = (state: typeof fixture.state, round = 1) =>
  steps(state, round)?.map((step) => `${step.id} ${step.state}`);

describe("writing steps", () => {
  it("follows the run from the draft to the person's turn", () => {
    expect(outline("drafting")).toEqual(["job done", "draft current", "check next", "turn next"]);
    expect(outline("reviewing")).toEqual(["job done", "draft done", "check current", "turn next"]);
  });

  it("adds the improving step from the second round on", () => {
    const improving = ["job done", "draft done", "improve current", "check next", "turn next"];
    expect(outline("revising")).toEqual(improving);
    expect(outline("drafting", 2)).toEqual(improving);
    expect(outline("reviewing", 2)).toEqual([
      "job done",
      "draft done",
      "improve done",
      "check current",
      "turn next",
    ]);
  });

  it("names who is at work on the current step only", () => {
    const working = steps("reviewing")?.filter((step) => step.detail !== undefined);
    expect(working).toHaveLength(1);
    expect(working?.[0]?.detail).toMatch(/ is checking$/u);
  });

  it("shows nothing when no model is at work", () => {
    expect(steps("awaiting-approval")).toBeNull();
    expect(
      writingSteps({
        ...fixture,
        state: "drafting",
        execution: { ...fixture.execution, status: "interrupted" },
      }),
    ).toBeNull();
  });
});

describe("WritingProgress", () => {
  const view = (props: Partial<Parameters<typeof WritingProgress>[0]> = {}) =>
    renderToStaticMarkup(
      <WritingProgress steps={steps("reviewing") ?? []} elapsedMs={65_000} {...props} />,
    );

  it("says waiting is enough and marks the one current step", () => {
    const html = view();
    expect(html).toContain("You can close this page, Redakloop keeps going.");
    expect(html.match(/aria-current="step"/gu)).toHaveLength(1);
    expect(html).toContain("Check every line against your documents");
  });

  it("announces the step without the running clock", () => {
    const status = /role="status">([^<]*)</u.exec(view())?.[1];
    expect(status).toMatch(/is checking$/u);
  });

  it("offers Stop only when the run can be stopped, and holds it while stopping", () => {
    expect(view()).not.toContain("<button");
    expect(view({ onStop: () => undefined })).toContain(">Stop</button>");
    expect(view({ onStop: () => undefined, stopping: true })).toMatch(
      /disabled=""[^>]*>Stopping…/u,
    );
  });
});
