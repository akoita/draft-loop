import { describe, expect, it } from "vitest";

import { chooseCvSelection } from "./cv-selection-tiers.js";
import {
  applyRequirementEvidenceGrades,
  gradingCompleteness,
  parseRequirementEvidenceGrades,
  type RequirementEvidenceGradeAnswer,
  requirementEvidenceGradeSummary,
  requirementEvidenceGradingCoverage,
} from "./requirement-evidence-grade.js";
import type { RequirementEvidenceMap } from "./requirement-evidence-map.js";

// Fictional requirements and evidence ids only (#3779).
const map: RequirementEvidenceMap = {
  mode: "semantic",
  chunkCount: 3,
  entries: [
    {
      requirementId: "r-sched",
      candidates: [
        { chunkId: "e-sched", origin: "semantic" },
        { chunkId: "e-shared", origin: "semantic" },
      ],
    },
    { requirementId: "r-ops", candidates: [{ chunkId: "e-shared", origin: "semantic" }] },
  ],
};
const answer = (
  requirementId: string,
  chunkId: string,
  grade: RequirementEvidenceGradeAnswer["grade"] = "supports",
): RequirementEvidenceGradeAnswer => ({ requirementId, chunkId, grade, reason: "Fictional." });

describe("grading completeness (#3779)", () => {
  it("tells no candidates, no usable verdicts, partial and complete apart", () => {
    const empty: RequirementEvidenceMap = { ...map, entries: [] };
    expect(gradingCompleteness(applyRequirementEvidenceGrades(empty, []))).toBe("no-candidates");
    // An empty answer for a map with pairs is not a negative verdict: the map stays ungraded.
    const unusable = applyRequirementEvidenceGrades(map, []);
    expect(unusable.grading.status).toBe("failed");
    expect(
      unusable.entries.flatMap(({ candidates }) => candidates.map(({ grade }) => grade)),
    ).toEqual([undefined, undefined, undefined]);
    expect(gradingCompleteness(applyRequirementEvidenceGrades(map, undefined))).toBe("failed");
    const partial = applyRequirementEvidenceGrades(map, [answer("r-sched", "e-sched")]);
    expect(gradingCompleteness(partial)).toBe("partial");
    const complete = applyRequirementEvidenceGrades(map, [
      answer("r-sched", "e-sched"),
      answer("r-sched", "e-shared", "does-not-support"),
      answer("r-ops", "e-shared", "partly-supports"),
    ]);
    expect(gradingCompleteness(complete)).toBe("complete");
    // The recorded summary keeps its format.
    expect(Object.keys(requirementEvidenceGradeSummary(complete))).not.toContain("completeness");
  });

  it("reads a map graded before completeness existed as complete", () => {
    const legacy = {
      grading: {
        status: "graded" as const,
        instructionsVersion: "evidence-grade-v1",
        gradedPairs: 1,
      },
    };
    expect(gradingCompleteness(legacy)).toBe("complete");
  });

  it("reconciles counts by requirement from distinct validated pairs", () => {
    const coverage = requirementEvidenceGradingCoverage(map, [
      answer("r-sched", "e-shared"),
      answer("r-sched", "e-shared"),
      answer("r-unknown", "e-sched"),
    ]);
    expect(coverage).toEqual({
      completeness: "partial",
      expectedPairs: 3,
      gradedPairs: 1,
      requirements: [
        { requirementId: "r-sched", expectedPairs: 2, gradedPairs: 1 },
        { requirementId: "r-ops", expectedPairs: 1, gradedPairs: 0 },
      ],
    });
  });

  it("drops duplicate, unknown and malformed answers before counting", () => {
    const input = {
      requirements: [{ id: "r-sched", text: "Scheduling" }],
      chunks: [{ id: "e-sched", text: "Built a fictional warehouse schedule." }],
      pairs: [{ requirementId: "r-sched", chunkId: "e-sched" }],
    };
    const parsed = parseRequirementEvidenceGrades(
      {
        grades: [
          { requirementId: "r-sched", chunkId: "e-other", grade: "supports", reason: "Unknown." },
          {
            requirementId: "r-sched",
            chunkId: "e-sched",
            grade: "supports",
            reason: "Line\nbreak",
          },
        ],
      },
      input,
    );
    expect(parsed).toEqual([]);
    expect(applyRequirementEvidenceGrades(map, parsed).grading.status).toBe("failed");
  });

  it("lets an ungraded pair of a partly graded map fall back without overriding a verdict", () => {
    const graded = applyRequirementEvidenceGrades(map, [
      answer("r-sched", "e-sched", "does-not-support"),
      answer("r-sched", "e-shared", "does-not-support"),
    ]);
    expect(gradingCompleteness(graded)).toBe("partial");
    const entry = (id: string) => ({
      id,
      subjectId: "employment-1",
      roleFactIds: [],
      action: { basis: "inferred", value: `Did ${id}`, readsFrom: { entryIds: [], factIds: [] } },
      part: null,
      scale: null,
      outcome: null,
      consequence: null,
      skills: [],
      strength: "activity-only",
    });
    const selection = chooseCvSelection({
      ledger: {
        schemaVersion: 1,
        id: "ledger-1",
        version: 1,
        createdAt: "2026-12-11T10:00:00.000Z",
        profile: { id: "profile-1", version: 1, checksum: "a".repeat(64) },
        entries: [entry("e-sched"), entry("e-shared")],
        patterns: [],
      } as never,
      usableEntryIds: ["e-sched", "e-shared"],
      requirements: [
        { id: "r-sched", priority: "critical" },
        { id: "r-ops", priority: "critical" },
      ],
      graded,
      roleFrame: { roles: [] } as never,
      createdAt: "2026-12-11T10:00:00.000Z",
    });
    const answersOf = (id: string) =>
      selection.items.find(({ entryId }) => entryId === id)?.answers ?? [];
    // Explicit negatives for r-sched hold; the ungraded r-ops pair counts as a retrieval match.
    expect(answersOf("e-sched")).toEqual([]);
    expect(answersOf("e-shared")).toEqual([{ requirementId: "r-ops", support: "partly-supports" }]);
  });
});
