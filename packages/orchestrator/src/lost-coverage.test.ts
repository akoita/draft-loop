import type { DraftArtifact } from "@draft-loop/schemas";
import type { RequirementCoverageAssessment } from "@draft-loop/validation";
import { describe, expect, it } from "vitest";

import { COVERAGE_LOST_CODE, lostCoverageFindings, previousRoundDraft } from "./lost-coverage.js";

function assessment(
  requirementId: string,
  status: RequirementCoverageAssessment["status"],
  basis: RequirementCoverageAssessment["basis"] = "judgement",
): RequirementCoverageAssessment {
  return { requirementId, status, basis, evidence: [], rationale: "Fictional." };
}

describe("lostCoverageFindings", () => {
  it("reports each requirement covered before and not now, on any basis", () => {
    const findings = lostCoverageFindings({
      previous: [
        assessment("judged", "covered"),
        assessment("word-match", "covered", "lexical"),
        assessment("kept", "covered"),
        assessment("never", "uncovered"),
        assessment("gap", "covered"),
      ],
      current: [
        assessment("judged", "uncovered"),
        assessment("word-match", "needs-judgement", "semantic-candidate"),
        assessment("kept", "covered", "lexical"),
        assessment("never", "uncovered"),
        assessment("gap", "explicit-gap", "lexical"),
      ],
      findings: [],
    });
    expect(findings.map(({ code, requirementId }) => [code, requirementId])).toEqual([
      [COVERAGE_LOST_CODE, "judged"],
      [COVERAGE_LOST_CODE, "word-match"],
    ]);
    expect(findings.map(({ severity }) => severity)).toEqual(["error", "warning"]);
  });

  it("leaves a requirement the revision already reported as dropped, and the first round", () => {
    const previous = [assessment("req-1", "covered")];
    const current = [assessment("req-1", "needs-judgement")];
    expect(
      lostCoverageFindings({
        previous,
        current,
        findings: [
          {
            code: "coverage-block-dropped",
            severity: "warning",
            message: "dropped",
            requirementId: "req-1",
          },
        ],
      }),
    ).toEqual([]);
    expect(lostCoverageFindings({ previous: undefined, current, findings: [] })).toEqual([]);
  });

  it("only announces a loss the critic weighs itself (#4252)", () => {
    const findings = lostCoverageFindings({
      previous: [assessment("req-1", "covered")],
      current: [assessment("req-1", "uncovered")],
      findings: [],
      blocks: false,
    });
    expect(findings.map(({ severity }) => severity)).toEqual(["warning"]);
  });

  it("blocks on a dropped requirement the critique now finds uncovered (#3582)", () => {
    const findings = lostCoverageFindings({
      previous: [assessment("req-1", "covered")],
      current: [assessment("req-1", "uncovered")],
      findings: [
        {
          code: "coverage-block-dropped",
          severity: "warning",
          message: "dropped",
          requirementId: "req-1",
        },
      ],
    });
    expect(findings.map(({ code, severity }) => [code, severity])).toEqual([
      [COVERAGE_LOST_CODE, "error"],
    ]);
  });

  describe("with both drafts (#3929)", () => {
    const draft = (blocks: readonly [string, string][]) =>
      ({
        sections: [{ id: "s", blocks: blocks.map(([id, text]) => ({ id, text })) }],
      }) as unknown as DraftArtifact;
    const cited = (blockId: string): RequirementCoverageAssessment => ({
      ...assessment("req-1", "covered"),
      evidence: [{ blockId }],
    });
    const lost = (current: DraftArtifact, previous = draft([["old-1", "Built the evaluation."]])) =>
      lostCoverageFindings({
        previous: [cited("old-1")],
        current: [assessment("req-1", "uncovered")],
        findings: [],
        previousArtifact: previous,
        currentArtifact: current,
      }).map(({ severity }) => severity);

    it("warns when every cited line is still there word for word, under a new id", () => {
      expect(lost(draft([["new-9", "Built the evaluation."]]))).toEqual(["warning"]);
    });

    it("still blocks when a cited line was reworded or dropped", () => {
      expect(lost(draft([["new-9", "Built the evaluation on fixtures."]]))).toEqual(["error"]);
      expect(lost(draft([]))).toEqual(["error"]);
    });

    it("still blocks when the previous critique cited no line", () => {
      expect(
        lostCoverageFindings({
          previous: [assessment("req-1", "covered")],
          current: [assessment("req-1", "uncovered")],
          findings: [],
          previousArtifact: draft([]),
          currentArtifact: draft([]),
        }).map(({ severity }) => severity),
      ).toEqual(["error"]);
    });

    it("reads the draft the previous round's critique judged", () => {
      const base = { runId: "r", contextSnapshotId: "c", status: "completed" };
      const first = draft([["a", "First."]]);
      const revised = draft([["b", "Revised."]]);
      expect(
        previousRoundDraft({
          runId: "r",
          contextSnapshotId: "c",
          round: 3,
          executionHistory: [
            { ...base, round: 1, step: "author", output: first },
            { ...base, round: 2, step: "revision", output: revised },
            { ...base, round: 2, step: "critic", output: { findings: [] } },
          ],
        }),
      ).toBe(revised);
    });
  });
});
