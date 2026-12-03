import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApprovalSetAsideConfirm, ApprovalSetAsideSummary } from "./approval-set-aside.js";
import { approvalSetAside } from "./approval-set-aside-model.js";
import type { ReviewClaim, ReviewFinding } from "./model.js";
import { ApprovalOverrideEditor } from "./review-footer.js";

const finding = (overrides: Partial<ReviewFinding>): ReviewFinding => ({
  id: "f1",
  code: "coverage-omitted-accomplishment",
  category: "coverage",
  severity: "error",
  message: "The CV leaves out the billing migration.",
  decision: "rejected",
  agreement: "critic-only",
  ...overrides,
});

const claims: readonly ReviewClaim[] = [
  {
    id: "c1",
    text: "Led the billing migration.",
    status: "verified",
    evidence: [
      {
        sourcePath: "notes.md",
        locator: "lines 4-6",
        excerpt: "Migrated billing.",
        status: "supports",
      },
    ],
  },
];

const notReady = { applicationReady: false };
const noop = () => undefined;

describe("approvalSetAside", () => {
  it("is null for a ready run, so approval goes ahead as before", () => {
    expect(approvalSetAside({ applicationReady: true }, [finding({})], claims)).toBeNull();
    expect(approvalSetAside(null, [finding({})], claims)).toBeNull();
    expect(approvalSetAside(undefined, [finding({})], claims)).toBeNull();
  });

  it("is null when no blocking left-out finding was set aside", () => {
    expect(
      approvalSetAside(
        notReady,
        [
          finding({ severity: "warning" }),
          finding({ id: "f2", decision: "pending" }),
          finding({ id: "f3", code: "unsupported-claim" }),
        ],
        claims,
      ),
    ).toBeNull();
  });

  it("lists each set-aside finding with its decision, reason and evidence", () => {
    const summary = approvalSetAside(
      notReady,
      [
        finding({ rationale: "  Already in the summary.  ", claimId: "c1" }),
        finding({ id: "f2", code: "editorial-missing-evidence", decision: "overridden" }),
        finding({ id: "f3", code: "unsupported-claim" }),
        finding({ id: "f4", severity: "warning" }),
      ],
      claims,
    );
    expect(summary).toEqual({
      findings: [
        {
          id: "f1",
          title: "The CV leaves out the billing migration.",
          decision: "rejected",
          reason: "Already in the summary.",
          evidence: [{ sourcePath: "notes.md", locator: "lines 4-6" }],
        },
        {
          id: "f2",
          title: "The CV leaves out the billing migration.",
          decision: "overridden",
          reason: null,
          evidence: [],
        },
      ],
      otherBlockingCount: 1,
    });
  });
});

describe("the approval step for a draft that is not ready", () => {
  const summary = approvalSetAside(
    notReady,
    [
      finding({ rationale: "Already in the summary.", claimId: "c1" }),
      finding({ id: "f3", code: "unsupported-claim" }),
    ],
    claims,
  );
  if (summary === null) throw new Error("expected a summary");

  it("shows each finding in words, not only a count", () => {
    const html = renderToStaticMarkup(<ApprovalSetAsideSummary summary={summary} />);
    expect(html).toContain("1 blocking finding about left-out content was set aside");
    expect(html).toContain("The CV leaves out the billing migration.");
    expect(html).toContain("You rejected it.");
    expect(html).toContain("Your reason: Already in the summary.");
    expect(html).toContain("<strong>notes.md</strong> · lines 4-6");
    expect(html).toContain("1 other blocking finding is not listed here");
    expect(html).toContain("Rejecting a finding is your call");
  });

  it("is one labelled step with a way back and a button that names the consequence", () => {
    const html = renderToStaticMarkup(
      <ApprovalSetAsideConfirm
        confirmation={{ summary, open: true, onOpenChange: noop, disabled: false, onConfirm: noop }}
      />,
    );
    expect(html).toContain('aria-label="Check what approving sets aside"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain("Back to review");
    expect(html).toContain("Approve without this content");
    expect(html).not.toContain('type="checkbox"');
  });

  it("shows the same list above the override reason", () => {
    const override = {
      open: true,
      onOpenChange: noop,
      reason: "",
      onReasonChange: noop,
      disabled: false,
      onSubmit: noop,
    };
    expect(
      renderToStaticMarkup(<ApprovalOverrideEditor override={override} setAside={summary} />),
    ).toContain("You rejected it.");
    expect(renderToStaticMarkup(<ApprovalOverrideEditor override={override} />)).not.toContain(
      "set aside",
    );
  });
});
