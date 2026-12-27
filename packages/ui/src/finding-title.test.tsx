import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { findingRequirement } from "./finding-requirement.js";
import { findingTitle } from "./finding-title.js";
import { createFixtureReviewState, type ReviewFinding, type ReviewScreenState } from "./model.js";
import { ReviewWorkspace } from "./review.js";

const requirement = { id: "req-1", text: "Lead synthetic platform migrations" };

function coverageFinding(overrides: Partial<ReviewFinding> = {}): ReviewFinding {
  return {
    id: "finding-requirement",
    code: "uncovered-requirement",
    category: "coverage",
    severity: "warning",
    message: "Requirement is not covered by deterministic token matching.",
    decision: "pending",
    agreement: "critic-only",
    requirement,
    ...overrides,
  };
}

function stateWith(findings: readonly ReviewFinding[]): ReviewScreenState {
  return { ...createFixtureReviewState(), findings };
}

describe("findingTitle", () => {
  it("names the requirement a word-match coverage finding is about", () => {
    expect(findingTitle(coverageFinding())).toBe(
      "Not found in the CV wording: Lead synthetic platform migrations",
    );
  });

  it("names the requirement whose covering line was removed", () => {
    expect(findingTitle(coverageFinding({ code: "coverage-block-dropped" }))).toBe(
      "A line covering this requirement was removed: Lead synthetic platform migrations",
    );
  });

  it("keeps the message without a resolved requirement or for other codes", () => {
    const { requirement: _omitted, ...unresolved } = coverageFinding();
    expect(findingTitle(unresolved)).toBe(unresolved.message);
    expect(findingTitle(coverageFinding({ code: "unsupported-claim", message: "Cite it." }))).toBe(
      "Cite it.",
    );
    expect(findingTitle(coverageFinding({ code: "toString" }))).toBe(
      "Requirement is not covered by deterministic token matching.",
    );
  });
});

describe("findingRequirement", () => {
  it("resolves the text, collapsing line breaks and bounding its length", () => {
    const texts = new Map([
      ["req-1", "Lead synthetic\r\n  platform\nmigrations"],
      ["req-long", "x".repeat(400)],
    ]);
    expect(findingRequirement("req-1", texts)).toEqual(requirement);
    expect(findingRequirement("req-long", texts)?.text).toHaveLength(300);
  });

  it("omits an unknown, missing, or blank requirement", () => {
    const texts = new Map([["req-blank", " \n "]]);
    expect(findingRequirement("req-unknown", texts)).toBeUndefined();
    expect(findingRequirement(undefined, texts)).toBeUndefined();
    expect(findingRequirement("req-1", undefined)).toBeUndefined();
    expect(findingRequirement("req-blank", texts)).toBeUndefined();
  });
});

describe("finding titles in the review", () => {
  it("renders the requirement-naming title in the finding queue", () => {
    const html = renderToStaticMarkup(
      <ReviewWorkspace state={stateWith([coverageFinding()])} onAction={() => undefined} />,
    );
    expect(html).toContain(
      '<span class="finding-summary-message">Not found in the CV wording: Lead synthetic platform migrations</span>',
    );
    expect(html).not.toContain("Requirement is not covered by deterministic token matching.");
  });
});
