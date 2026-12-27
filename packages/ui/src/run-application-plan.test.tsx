import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createFixtureReviewState, type ReviewScreenState } from "./model.js";
import { ReviewWorkspace } from "./review.js";
import { type RunApplicationPlanView, runApplicationPlanDisplay } from "./run-application-plan.js";

const plan: RunApplicationPlanView = {
  themes: [
    {
      title: "Tokenisation",
      rationale: "The job centres on it.",
      requirements: ["Build tokenisation services"],
      proofCount: 2,
      gap: false,
    },
    {
      title: "Kubernetes",
      rationale: "No approved evidence supports it.",
      requirements: [],
      proofCount: 0,
      gap: true,
    },
  ],
  summaryAngle: "Lead with tokenisation delivery.",
  coreAreas: ["Tokenisation", "Payments"],
  cuts: [{ action: "compress", target: "Certification list", reason: "The job ignores it." }],
  review: "revised",
  reviewPoints: ["Lead with tokenisation."],
};

function render(applicationPlan?: RunApplicationPlanView | null): string {
  const state: ReviewScreenState = {
    ...createFixtureReviewState(),
    ...(applicationPlan === undefined ? {} : { applicationPlan }),
  };
  return renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);
}

describe("Application plan in Run details", () => {
  it("shows themes, what leads, what is cut and the gaps", () => {
    const html = render(plan);
    expect(html).toContain("Application plan");
    expect(html).toContain("Tokenisation");
    expect(html).toContain("2 supporting accomplishments");
    expect(html).toContain("Lead with tokenisation delivery.");
    expect(html).toContain("Compress: Certification list — The job ignores it.");
    expect(html).toContain("Gaps: central themes your evidence does not support");
    expect(html).toContain("Kubernetes");
    expect(html).toContain("The critic asked for changes and the author revised the plan once.");
    expect(html).toContain("Lead with tokenisation.");
  });

  it("leaves a run that made no plan exactly as before", () => {
    const before = render();
    expect(render(null)).toBe(before);
    expect(before).not.toContain("Application plan");
  });

  it("keeps supported themes and gaps apart", () => {
    const display = runApplicationPlanDisplay(plan);
    expect(display?.themes.map(({ title }) => title)).toEqual(["Tokenisation"]);
    expect(display?.gaps.map(({ title }) => title)).toEqual(["Kubernetes"]);
  });
});
