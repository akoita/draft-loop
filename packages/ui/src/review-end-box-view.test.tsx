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

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("missing fixture value");
  return value;
}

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

  it("lists the gaps as things to prepare for, not as blocking findings (#3638)", () => {
    const html = render(gapsOnly, "guided");
    expect(html).toContain("2 to prepare for");
    expect(html).toContain("No evidence found for: gap-a");
    // The queue and the footer no longer count them as blocking.
    expect(html).toContain("0 blocking · 1 warning");
    expect(html).not.toContain("Mark 2 confirmed gaps as known");
    expect(html).not.toMatch(/Approve and download PDF <span[^>]*>\(Alt\+A\)<\/span><\/button>/u);
    expect(html).not.toContain("2 blocking findings need a decision");
  });

  it("ends each requirement with one full stop", () => {
    const [first, second, ...others] = gapsOnly.findings;
    const html = render(
      {
        ...gapsOnly,
        findings: [
          { ...must(first), message: "You explain your choices clearly." },
          { ...must(second), message: "Fluent English" },
          ...others,
        ],
      },
      "guided",
    );
    expect(html).toContain("</strong> You explain your choices clearly. <strong>");
    expect(html).toContain("</strong> Fluent English. <strong>");
  });

  it("offers no finding decisions on a run that stopped before approval", () => {
    const html = render({ ...gapsOnly, state: "stopped" }, "guided");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Reject<\/button>/u);
    expect(html).not.toMatch(/<button(?![^>]*disabled)[^>]*>Reject<\/button>/u);
    expect(html).toContain("This review stopped before approval");
  });

  it("keeps today's banner and no What now box under Show everything", () => {
    const html = render(gapsOnly, "everything");
    expect(html).not.toContain("Your CV is ready to send");
    expect(html).not.toMatch(/<section hidden="" class="validation-banner/u);
  });

  it("offers to open a run left on its budget stop for approval, without a dead Approve", () => {
    const html = render({ ...gapsOnly, state: "budget-exhausted" }, "guided");
    expect(html).toContain("This review used its budget");
    expect(html).toMatch(
      /<button class="button button-primary" type="button">Open it for approval<\/button>/u,
    );
    expect(html).toContain("The review stopped before approval");
    expect(html).not.toContain("Your turn: review the findings, then approve");
  });

  it("keeps or starts a new review when the time limit refuses a revision (#3699)", () => {
    const accepted: ReviewScreenState = {
      ...gapsOnly,
      reviewComplete: true,
      revisionBlocked: "time",
      findings: [
        {
          id: "claim-1",
          code: "unsupported-claim",
          category: "factuality",
          severity: "error",
          message: "The claim is not in your documents.",
          decision: "accepted",
          agreement: "critic-only",
        },
      ],
    };
    const html = render(accepted, "guided");
    expect(html).toContain("1 point needs your OK");
    expect(html).toContain("This review can&#x27;t revise any more");
    expect(html).toMatch(/class="button button-secondary"[^>]*>Start a new review<\/button>/u);
  });

  it("offers a new review and leaving it as it is once the budget ran out", () => {
    const html = render({ ...gapsOnly, state: "budget-exhausted" }, "guided");
    expect(html).toMatch(/class="button button-secondary"[^>]*>Start a new review<\/button>/u);
    expect(html).toMatch(/class="button button-quiet"[^>]*>Leave it as it is<\/button>/u);
  });

  it("makes a new review the main choice for a stopped run", () => {
    const html = render({ ...gapsOnly, state: "stopped" }, "guided");
    expect(html).toMatch(/class="button button-primary"[^>]*>Start a new review<\/button>/u);
    expect(html).toContain("Leave it as it is");
  });

  it("names failing checks plainly and folds their codes under the box", () => {
    const html = render(
      {
        ...gapsOnly,
        approvalReadiness: {
          ...must(gapsOnly.approvalReadiness),
          blockers: [
            { code: "deterministic-error", check: "uncovered-requirement" },
            { code: "report-error" },
          ],
        } as NonNullable<ReviewScreenState["approvalReadiness"]>,
      },
      "guided",
    );
    expect(html).toContain("One last check before you approve");
    expect(html).toContain("What the checks found");
    expect(html).not.toContain("Not ready:");
  });
});
