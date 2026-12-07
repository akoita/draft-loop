import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DisplayPreferenceProvider } from "./display-preference.js";
import { createFixtureReviewState, type ReviewScreenState } from "./model.js";
import { ReviewWorkspace } from "./review.js";

const fixture = createFixtureReviewState();

/** A reviewed draft whose only blockers are two requirement gaps the critic confirmed. */
const gapsOnly: ReviewScreenState = {
  ...fixture,
  state: "awaiting-approval",
  execution: { ...fixture.execution, status: "idle", step: null },
  findings: [
    ...["gap-a", "gap-b"].map((id) => ({
      id,
      code: "uncovered-requirement",
      category: "coverage" as const,
      severity: "error" as const,
      message: `No evidence found for: ${id}`,
      decision: "pending" as const,
      agreement: "critic-only" as const,
    })),
    ...fixture.findings.filter((finding) => finding.severity === "warning"),
  ],
  approvalReadiness: {
    artifactId: fixture.artifact.id,
    artifactVersion: fixture.artifact.version,
    applicationReady: false,
    blockers: [{ code: "deterministic-error", check: "uncovered-requirement" }],
  },
};

function render(state: ReviewScreenState, mode: "guided" | "everything"): string {
  return renderToStaticMarkup(
    <DisplayPreferenceProvider value={{ preference: { mode, guideHidden: false } }}>
      <ReviewWorkspace state={state} onAction={() => undefined} onMarkKnownGaps={() => undefined} />
    </DisplayPreferenceProvider>,
  );
}

describe("the end of the review on the simple path (#3637)", () => {
  it("says the CV is ready and offers one Approve when only confirmed gaps block", () => {
    const html = render(gapsOnly, "guided");
    expect(html).toContain('aria-label="What now"');
    expect(html).toContain("Your CV is ready to send");
    expect(html).toMatch(
      /<button class="button button-primary" type="button">Approve and download PDF<\/button>/u,
    );
    expect(html).toContain("Approving keeps these requirements in the run history as known gaps.");
    // The banner and hint it replaces stay out of the way.
    expect(html).not.toContain("Read the draft and each finding.");
    expect(html).toMatch(/<section hidden="" class="validation-banner/u);
  });

  it("keeps today's banner and no What now box under Show everything", () => {
    const html = render(gapsOnly, "everything");
    expect(html).not.toContain("Your CV is ready to send");
    expect(html).not.toMatch(/<section hidden="" class="validation-banner/u);
  });

  it("says a review that ran out of budget has ended, without a dead Approve", () => {
    const html = render({ ...gapsOnly, state: "budget-exhausted" }, "guided");
    expect(html).toContain("This review stopped before approval");
    expect(html).toContain("The review stopped before approval");
    expect(html).not.toContain("Your turn: review the findings, then approve");
  });
});
