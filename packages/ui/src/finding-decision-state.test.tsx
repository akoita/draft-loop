import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DisplayPreferenceProvider } from "./display-preference.js";
import { FindingDecisionState, otherUndecidedBlocking } from "./finding-decision-state.js";
import {
  createFixtureReviewState,
  type FindingDecision,
  type ReviewFinding,
  type ReviewScreenState,
} from "./model.js";
import { ReviewWorkspace } from "./review.js";

const fixture = createFixtureReviewState();

function point(id: string, overrides: Partial<ReviewFinding> = {}): ReviewFinding {
  return {
    id,
    code: "coverage-omitted-accomplishment",
    category: "coverage",
    severity: "error",
    message: `The CV leaves out the fictional accomplishment ${id}.`,
    decision: "pending",
    agreement: "critic-only",
    ...overrides,
  };
}

function render(findings: readonly ReviewFinding[], state: Partial<ReviewScreenState> = {}) {
  return renderToStaticMarkup(
    <DisplayPreferenceProvider value={{ preference: { mode: "guided", guideHidden: false } }}>
      <ReviewWorkspace
        state={{
          ...fixture,
          state: "awaiting-approval",
          execution: { ...fixture.execution, status: "idle", step: null },
          round: 1,
          findings,
          ...state,
        }}
        onAction={() => undefined}
      />
    </DisplayPreferenceProvider>,
  );
}

const atLimit = { round: fixture.providerTransmissionPreflight.budget.maxRounds };
const recorded = (label: string) =>
  new RegExp(
    `<button class="button button-selected"[^>]*><span aria-hidden="true">✓ </span>${label}</button>`,
    "u",
  );

describe("a finding with a recorded decision", () => {
  it("marks Accept as recorded, says what happens next and offers the revision", () => {
    const html = render([point("a", { decision: "accepted" })]);
    expect(html).toMatch(recorded("Accepted"));
    expect(html).toMatch(/aria-disabled="true"[^>]*><span aria-hidden="true">✓ <\/span>Accepted/u);
    expect(html).toContain("Your decision is saved.");
    expect(html).toContain("The finding stays here and blocks approval until a revision fixes it.");
    expect(html).toContain("To change your mind, choose another decision.");
    expect(html).toContain("Accepted · waiting for a revision");
    expect(html).toMatch(
      /<div class="finding-decision-state">.*?<button class="button button-primary" type="button">Request revision<\/button>/u,
    );
    // The box above says the same, and its action is the revision.
    expect(html).toContain("1 accepted point waits for a revision");
    expect(html).not.toContain("1 point needs your OK");
  });

  it("asks for the other blocking findings first", () => {
    const findings = [point("a", { decision: "accepted" }), point("b"), point("c")];
    expect(otherUndecidedBlocking(findings, "a")).toBe(2);
    expect(otherUndecidedBlocking(findings, "b")).toBe(1);
    const html = render(findings);
    expect(html).toContain("Decide the 2 other blocking findings, then request a revision.");
    // The accepted one no longer needs the person's OK, here or in the footer.
    expect(html).toContain("2 points need your OK");
    expect(html).toContain("2 blocking findings need a decision");
    const card = renderToStaticMarkup(
      <FindingDecisionState
        finding={point("a", { decision: "accepted" })}
        context={{ revisionAvailable: true }}
        undecidedBlocking={2}
        onRequestRevision={() => undefined}
      />,
    );
    expect(card).not.toContain("<button");
  });

  it.each([
    ["rejected", "It does not block approval."],
    ["overridden", "choose another decision, or Overridden to edit your reason."],
    ["deferred", "It still blocks approval until you choose another decision."],
  ] as const satisfies readonly (readonly [FindingDecision, string])[])(
    "says what %s means for approval",
    (decision, text) => {
      const card = renderToStaticMarkup(
        <FindingDecisionState
          finding={point("a", { decision })}
          context={{ revisionAvailable: true }}
          undecidedBlocking={0}
          onRequestRevision={() => undefined}
        />,
      );
      expect(card).toContain("Your decision is saved.");
      expect(card).toContain(text);
      expect(card).not.toContain("<button");
    },
  );
});

describe("a finding the last revision did not fix", () => {
  it("says so and what the person can do while a revision is left", () => {
    const html = render([point("a", { returned: true })]);
    expect(html).toContain("Not fixed by the last revision");
    expect(html).toContain("The last revision did not fix this.");
    expect(html).toContain("Accept it for one more try");
    expect(html).not.toContain("Your decision is saved.");
  });

  it("does not suggest Accept once no revision is left", () => {
    const html = render([point("a", { returned: true })], atLimit);
    expect(html).toContain("No revision is left. Correct the CV yourself and choose Override");
    expect(html).not.toContain("Accept it for one more try");
  });

  it("shows nothing extra on a new, undecided finding", () => {
    expect(render([point("a")])).not.toContain("finding-decision-state");
  });
});
