import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { NextStep } from "./next-step.js";
import { NextStepCard, type NextStepCardProps } from "./next-step-card.js";

const noop = () => undefined;

function card(step: NextStep, props: Partial<NextStepCardProps> = {}) {
  return renderToStaticMarkup(
    <NextStepCard
      step={step}
      onManageEvidence={noop}
      onManageProfile={noop}
      onNewApplication={noop}
      onOpenApplication={noop}
      {...props}
    />,
  );
}

describe("NextStepCard", () => {
  it.each<[NextStep["stage"], string, string]>([
    ["career", "Tell us about your career", "Go to Career evidence"],
    ["profile", "Check what we found", "Open Career profile"],
    ["job", "Add the job you want", "New application"],
    ["done", "Ready for your next job", "New application"],
  ])("names the %s step with one filled button", (stage, title, action) => {
    const html = card({ stage, application: null });
    expect(html).toContain(`>${title}</h2>`);
    expect(html).toContain(`>${action}</button>`);
    expect(html.match(/button-primary/gu)).toHaveLength(1);
  });

  it("shows no button when the host cannot create applications", () => {
    expect(
      card({ stage: "job", application: null }, { onNewApplication: undefined }),
    ).not.toContain("<button");
  });

  it("links to the whole list of steps only when asked to", () => {
    expect(card({ stage: "job", application: null })).not.toContain("Show me the steps");
    expect(card({ stage: "job", application: null }, { onShowSteps: noop })).toContain(
      ">Show me the steps</button>",
    );
  });
});
