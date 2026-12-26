import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { approvalSetAside } from "./approval-set-aside-model.js";
import { DisplayPreferenceProvider } from "./display-preference.js";
import {
  createFixtureReviewState,
  type ReviewAction,
  type ReviewFinding,
  type ReviewScreenState,
} from "./model.js";
import { ReviewWorkspace } from "./review.js";
import { reviewEndBox } from "./review-end-box.js";
import { SET_ASIDE_RATIONALE, setAsideReadinessOverride } from "./set-aside-override.js";

function leftOut(id: string, overrides: Partial<ReviewFinding> = {}): ReviewFinding {
  return {
    id,
    code: "coverage-omitted-accomplishment",
    category: "coverage",
    severity: "error",
    message: "The CV leaves out the billing migration.",
    decision: "rejected",
    agreement: "critic-only",
    ...overrides,
  };
}

const draft = { claims: [], sections: [] };

const echo = {
  applicationReady: false,
  blockers: [{ code: "report-error" }, { code: "disputed-dimension", dimension: "relevance" }],
} as const;

const override = (findings: readonly ReviewFinding[], readiness: typeof echo | null = echo) =>
  setAsideReadinessOverride(readiness, approvalSetAside(readiness, findings, draft));

describe("the override a set-aside finding records (#3762)", () => {
  it("turns the decisions into the readiness override", () => {
    expect(override([leftOut("a")])).toBe(SET_ASIDE_RATIONALE());
    expect(
      override([
        leftOut("a"),
        leftOut("b", { decision: "overridden", rationale: "Already in the summary." }),
        leftOut("warning", { severity: "warning", decision: "pending" }),
      ]),
    ).toBe(`2 findings set aside in review: ${SET_ASIDE_RATIONALE()}; Already in the summary.`);
    const long = override([leftOut("a", { rationale: "x".repeat(600) })]);
    expect(long).toHaveLength(500);
    expect(long?.endsWith("…")).toBe(true);
  });

  it("still needs a typed reason while another check or another blocking finding remains", () => {
    const mixed = {
      applicationReady: false,
      blockers: [...echo.blockers, { code: "deterministic-error", check: "missing-cv-header" }],
    } as const;
    const setAside = approvalSetAside(mixed, [leftOut("a")], draft);
    expect(setAsideReadinessOverride(mixed, setAside)).toBeNull();
    expect(
      setAsideReadinessOverride(
        { applicationReady: false, blockers: [{ code: "unmet-rubric-threshold" }] },
        setAside,
      ),
    ).toBeNull();
    expect(
      setAsideReadinessOverride({ applicationReady: false, blockers: [] }, setAside),
    ).toBeNull();
    // A blocking finding of another kind, even rejected, keeps the typed reason.
    expect(
      override([leftOut("a"), leftOut("b", { code: "unsupported-claim", category: "factuality" })]),
    ).toBeNull();
    expect(override([leftOut("a"), leftOut("b", { decision: "pending" })])).toBeNull();
    expect(override([leftOut("a", { decision: "accepted" })])).toBeNull();
    expect(override([])).toBeNull();
  });

  it("needs nothing when no final check fails", () => {
    expect(override([leftOut("a")], null)).toBeNull();
    expect(
      setAsideReadinessOverride(
        { applicationReady: true, blockers: [] },
        approvalSetAside(echo, [leftOut("a")], draft),
      ),
    ).toBeNull();
  });
});

function screenState(findings: readonly ReviewFinding[]): ReviewScreenState {
  const fixture = createFixtureReviewState();
  return {
    ...fixture,
    state: "awaiting-approval",
    findings,
    approvalReadiness: {
      artifactId: fixture.artifact.id,
      artifactVersion: fixture.artifact.version,
      ...echo,
    },
  };
}

function render(state: ReviewScreenState, onAction: (action: ReviewAction) => void = () => {}) {
  // Show everything keeps this footer; the simple path says it in its What now box.
  return renderToStaticMarkup(
    <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
      <ReviewWorkspace state={state} onAction={onAction} />
    </DisplayPreferenceProvider>,
  );
}

describe("approving after setting a left-out finding aside (#3762)", () => {
  it("offers Approve without a second reason", () => {
    const html = render(screenState([leftOut("a")]));

    expect(html).toContain("Approving records your decisions as the override.");
    expect(html).toContain(
      "Ready to approve: the final checks fail only on findings you set aside",
    );
    expect(html).toMatch(/>Next: approve</u);
    expect(html).not.toContain("Final CV checks block approval");
    expect(html).not.toContain("Approve with override");
    expect(html).toMatch(/title="Approve artifact \(Alt\+A\)"(?! disabled)/u);
  });

  it("reads as ready with the person's own edits, which approval checks again", () => {
    const state = screenState([leftOut("a", { decision: "overridden", rationale: "Added it." })]);
    const html = render({
      ...state,
      artifact: {
        ...state.artifact,
        sections: state.artifact.sections.map((section) => ({
          ...section,
          blocks: section.blocks.map((block) => ({ ...block, edited: true })),
        })),
      },
    });
    expect(html).toContain("Ready to approve: approving checks your edits again");
    expect(html).not.toContain("a readiness report finding blocks");
    expect(html).toMatch(/title="Approve artifact \(Alt\+A\)"(?! disabled)/u);
  });

  it("keeps the typed reason when a rejected finding says a claim is wrong", () => {
    const html = render(
      screenState([leftOut("a", { code: "unsupported-claim", category: "factuality" })]),
    );

    expect(html).toContain("Final CV checks block approval");
    expect(html).toContain("Approve with override");
    expect(html).toMatch(/title="Approve artifact \(Alt\+A\)" disabled=""/u);
  });

  it("reads as ready in the simple path's box", () => {
    const base = {
      simplePath: true,
      state: "awaiting-approval",
      hasArtifact: true,
      reviewComplete: true,
      working: false,
      approved: false,
      findings: [leftOut("a")],
      readiness: echo,
    } as const;
    expect(reviewEndBox(base)).toEqual({ kind: "checks" });
    expect(reviewEndBox({ ...base, setAsideSettled: true })).toEqual({
      kind: "ready",
      gaps: [],
      pendingGapIds: [],
      suggestions: 0,
    });
  });
});
