import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ReviewCoverageView } from "./coverage-contract.js";
import {
  blockOpening,
  COVERAGE_BLOCK_OPENING_LENGTH,
  coverageSummaryLine,
  RequirementCoveragePanel,
} from "./coverage-panel.js";
import { createFixtureReviewState } from "./model.js";
import { ReviewWorkspace } from "./review.js";

const fixture = createFixtureReviewState();
const knownBlock = fixture.artifact.sections[0]?.blocks[0];
const knownTitle = fixture.artifact.sections[0]?.title;
if (knownBlock === undefined || knownTitle === undefined) throw new Error("fixture has no block");

const coverage: ReviewCoverageView = {
  instructionsVersion: "coverage-judgement-v1",
  summary: { judged: 3, satisfied: 2, notSatisfied: 1, invalid: 0, unanswered: 0 },
  assessments: [
    {
      requirementId: "req-lexical",
      status: "covered",
      basis: "lexical",
      evidence: [{ blockId: knownBlock.id }],
      rationale: "Covered by matching wording in one CV block.",
    },
    {
      requirementId: "req-rule",
      status: "covered",
      basis: "protected-rule",
      evidence: [],
      rationale: "Covered under the strict degree rule.",
    },
    {
      requirementId: "req-candidate",
      status: "needs-judgement",
      basis: "semantic-candidate",
      evidence: [{ blockId: "block-not-in-draft" }],
      rationale: "Candidate awaiting judgement.",
    },
    {
      requirementId: "req-judged",
      requirementText: "Good knowledge of cloud services (Azure or AWS)",
      status: "uncovered",
      basis: "judgement",
      evidence: [],
      rationale: "The block does not show the skill.",
    },
    {
      requirementId: "req-gap",
      status: "explicit-gap",
      basis: "lexical",
      evidence: [],
      rationale: "Marked as an explicit gap by the author.",
    },
  ],
};

function render(value: ReviewCoverageView, collapsed = false): string {
  return renderToStaticMarkup(
    <RequirementCoveragePanel
      coverage={value}
      sections={fixture.artifact.sections}
      collapsed={collapsed}
      onToggle={() => undefined}
      onLocateBlock={() => undefined}
    />,
  );
}

describe("relevance and responsibilities (#4170)", () => {
  const rows = (kind: "requirement" | "responsibility", total: number, covered: number) =>
    Array.from({ length: total }, (_, at) => ({
      requirementId: `${kind}-${at}`,
      kind,
      status: at < covered ? ("covered" as const) : ("uncovered" as const),
      basis: "judgement" as const,
      evidence: [],
      rationale: "Fictional rationale.",
    }));
  const note = "The relevance score counts the requirements only.";

  it("shows both counts and says which one the score follows", () => {
    const html = render({
      ...coverage,
      assessments: [...rows("requirement", 10, 9), ...rows("responsibility", 6, 2)],
    });
    expect(html).toContain("9 of 10 requirements covered · 2 of 6 responsibilities covered");
    expect(html).toContain(note);
  });

  it("shows one count for a job without responsibilities", () => {
    const html = render({ ...coverage, assessments: rows("requirement", 10, 9) });
    expect(html).toContain("9 of 10 covered");
    expect(html).not.toContain(note);
  });
});

describe("coverage summary line", () => {
  it("reads like the CLI summary and names the instructions version", () => {
    expect(coverageSummaryLine(coverage)).toBe(
      "3 judged · 2 satisfied · 1 not satisfied · instructions coverage-judgement-v1",
    );
  });

  it("adds invalid and unanswered counts only when present", () => {
    expect(
      coverageSummaryLine({
        ...coverage,
        instructionsVersion: null,
        summary: { judged: 1, satisfied: 1, notSatisfied: 0, invalid: 2, unanswered: 1 },
      }),
    ).toBe("1 judged · 1 satisfied · 0 not satisfied · 2 invalid · 1 unanswered");
  });

  it("is omitted when the critic judged nothing", () => {
    expect(
      coverageSummaryLine({
        ...coverage,
        summary: { judged: 0, satisfied: 0, notSatisfied: 0, invalid: 0, unanswered: 0 },
      }),
    ).toBeNull();
  });
});

describe("requirement coverage panel", () => {
  it("lists every requirement with a spelled-out status and basis", () => {
    const html = render(coverage);

    expect(html).toContain('aria-label="requirement coverage"');
    expect(html).toContain("<h2>Requirement coverage</h2>");
    expect(html).toContain("3 judged · 2 satisfied · 1 not satisfied");
    expect(html.match(/class="coverage-row /gu)).toHaveLength(5);

    for (const status of ["Covered", "Needs judgement", "Uncovered", "Explicit gap"]) {
      expect(html).toContain(`>${status}</span>`);
    }
    for (const basis of [
      "matching wording",
      "strict rule",
      "semantic candidate (needs judgement)",
      "critic judgement",
    ]) {
      expect(html).toContain(`Assessed by ${basis}`);
    }
    for (const assessment of coverage.assessments) {
      // A row is named by its requirement, and by its id only when no text was recorded.
      expect(html).toContain(assessment.requirementText ?? assessment.requirementId);
      expect(html).toContain(assessment.rationale);
    }
    expect(html).not.toContain("req-judged");
  });

  it("renders the rows as a labelled list", () => {
    const html = render(coverage);
    expect(html).toContain(
      '<ul class="coverage-list" aria-label="Requirement coverage assessments">',
    );
    expect(html).toContain('aria-label="Draft blocks cited for req-lexical"');
  });

  it("links a cited block that exists in the draft and shows other ids as plain text", () => {
    const html = render(coverage);

    expect(html).toContain(
      `${knownTitle}<span class="coverage-block-opening"> · ${blockOpening(knownBlock.text)}</span>`,
    );
    expect(html).toContain('<button class="coverage-block coverage-block-link" type="button"');
    expect(html).toContain(", show in the draft</span>");
    expect(html).toContain('<span class="coverage-block">block-not-in-draft</span>');
    expect(html.match(/coverage-block-link/gu)).toHaveLength(1);
  });

  it("folds the cards behind a tally and offers them all", () => {
    const html = render(coverage, true);
    expect(html).toContain(
      '<span class="coverage-tally">2 of 5 covered · 3 not covered</span> · <button class="coverage-fold-toggle" type="button" aria-expanded="false" aria-controls="coverage-panel-body">show all</button>',
    );
    expect(html).toContain('id="coverage-panel-body" hidden=""');
    expect(html.match(/class="coverage-row /gu)).toHaveLength(5);
    expect(html).not.toContain("panel-toggle");

    const expanded = render(coverage, false);
    expect(expanded).toContain('aria-expanded="true"');
    expect(expanded).toContain(">show summary only</button>");
    expect(expanded).toContain('<div id="coverage-panel-body">');
  });

  it("omits the summary line when nothing was judged and folds with the tally toggle", () => {
    const html = render(
      {
        instructionsVersion: null,
        summary: { judged: 0, satisfied: 0, notSatisfied: 0, invalid: 0, unanswered: 0 },
        assessments: coverage.assessments.slice(0, 1),
      },
      true,
    );

    expect(html).not.toContain("coverage-summary");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="coverage-panel-body"');
    expect(html).toContain('id="coverage-panel-body" hidden=""');
  });
});

describe("coverage in the review workspace", () => {
  it("shows the panel under the Coverage tab when the review state carries coverage", () => {
    const html = renderToStaticMarkup(
      <ReviewWorkspace state={{ ...fixture, coverage }} onAction={() => undefined} />,
    );
    // Under a tab the panel is named by its tab, not by its own landmark label.
    expect(html).toContain('aria-labelledby="review-work-tab-coverage"');
    expect(html).toContain(
      'aria-label="Coverage, 2 of 5 covered" tabindex="-1">Coverage · 2/5</button>',
    );
    expect(html).toContain("Good knowledge of cloud services (Azure or AWS)");
  });

  it("hides the panel when coverage is null or absent", () => {
    for (const state of [{ ...fixture, coverage: null }, fixture]) {
      const html = renderToStaticMarkup(
        <ReviewWorkspace state={state} onAction={() => undefined} />,
      );
      expect(html).not.toContain("requirement coverage");
      expect(html).not.toContain("Requirement coverage");
    }
  });
});

describe("blockOpening", () => {
  it("keeps a short block whole and flattens its whitespace", () => {
    expect(blockOpening("Led the  payments\nmigration.")).toBe("Led the payments migration.");
  });

  it("cuts a long block at a word boundary with an ellipsis", () => {
    const opening = blockOpening(
      "Took strategic ownership of Ledgerline, the bank's main operational risk application, a fifteen-year-old system.",
    );
    expect(opening.endsWith("…")).toBe(true);
    expect(opening.length).toBeLessThanOrEqual(COVERAGE_BLOCK_OPENING_LENGTH + 1);
    expect(opening).toBe("Took strategic ownership of Ledgerline, the bank's main operational…");
  });
});
