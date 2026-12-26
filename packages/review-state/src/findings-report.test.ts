import { findingsReportSchema } from "@draft-loop/schemas/findings-report";
import type { RunRecord } from "@draft-loop/schemas/run-record";
import { describe, expect, it } from "vitest";

import {
  buildFindingsReport,
  findingsReportCsv,
  findingsReportMarkdown,
} from "./findings-report.js";

const record: RunRecord = {
  runId: "run-1",
  applicationPlan: null,
  rounds: [
    {
      number: 1,
      state: "revising",
      findings: [
        {
          id: "run-1:round:1:finding:0:unsupported-claim",
          code: "unsupported-claim",
          category: "factuality",
          severity: "error",
          message: "A fictional claim has no source C:\\path.",
          decision: "accepted",
          claimId: "c1",
        },
        {
          id: "run-1:round:1:finding:1:missing-requirement",
          code: "missing-requirement",
          category: "coverage",
          severity: "error",
          message: "No evidence found for: fictional | skill",
          decision: "rejected",
          requirementId: "r1",
        },
      ],
    },
    {
      number: 2,
      state: "awaiting-approval",
      findings: [
        {
          id: "run-1:round:2:finding:0:missing-requirement",
          code: "missing-requirement",
          category: "coverage",
          severity: "error",
          message: "No evidence found for: fictional | skill",
          decision: "pending",
          requirementId: "r1",
        },
        {
          id: "run-1:round:2:finding:1:weak-verb",
          code: "weak-verb",
          category: "quality",
          severity: "warning",
          message: "=SUM(A1) reads weak",
          decision: "deferred",
          sectionId: "s2",
        },
      ],
    },
  ],
  promptVersions: { author: "author-v1", critic: "critic-v1" },
  writerCalls: [],
};

const reportInput: Parameters<typeof buildFindingsReport>[0] = {
  record,
  run: { state: "awaiting-approval", round: 2, updatedAt: "2026-12-04T00:00:00.000Z" },
  models: {
    author: { company: "anthropic", modelId: "fictional-author" },
    critic: { company: "openai", modelId: "fictional-critic" },
  },
  requirements: [
    { id: "r1", text: "Fictional skill", kind: "requirement" },
    { id: "r2", text: "Another skill", kind: "responsibility" },
  ],
  coverage: {
    instructionsVersion: null,
    summary: { judged: 2, satisfied: 1, notSatisfied: 1, invalid: 0, unanswered: 0 },
    assessments: [
      {
        requirementId: "r1",
        status: "uncovered",
        basis: "judgement",
        evidence: [],
        rationale: "Not shown.",
      },
      {
        requirementId: "r2",
        status: "covered",
        basis: "lexical",
        evidence: [{ blockId: "b1" }],
        rationale: "Shown.",
      },
    ],
  },
  evidence: {
    runId: "run-1",
    mode: "semantic",
    chunkCount: 3,
    requirements: [
      {
        requirementId: "r2",
        candidates: [
          {
            chunkId: "k1",
            origin: "both",
            source: "cv.md",
            lineStart: 3,
            lineEnd: 5,
            grade: "supports",
          },
          { chunkId: "k2", origin: "keyword", source: "notes.md", grade: "does-not-support" },
        ],
      },
    ],
  },
  generatedAt: "2026-12-04T01:00:00.000Z",
};
const report = buildFindingsReport(reportInput);

describe("findings report", () => {
  it("summarises the latest round and keeps every round's findings", () => {
    expect(findingsReportSchema.parse(report)).toEqual(report);
    expect(report.summary).toEqual({
      findings: 2,
      blocking: 1,
      warnings: 1,
      open: 1,
      decisions: { pending: 1, deferred: 1 },
      categories: { coverage: 1, quality: 1 },
      coverage: {
        requirements: { covered: 0, total: 1 },
        responsibilities: { covered: 1, total: 1 },
      },
    });
    expect(report.findings).toHaveLength(4);
    expect(report.findings.map(({ round, change }) => `${round}:${change}`)).toEqual([
      "1:new",
      "1:new",
      "2:carried",
      "2:new",
    ]);
    expect(report.rounds[1]).toMatchObject({ number: 2, blocking: 1, gone: 1 });
  });

  it("counts requirements and responsibilities apart (#4170)", () => {
    const rows = [
      ...Array.from({ length: 10 }, (_, at) => ({
        id: `q${at}`,
        kind: "requirement",
        met: at < 9,
      })),
      ...Array.from({ length: 6 }, (_, at) => ({
        id: `d${at}`,
        kind: "responsibility",
        met: at < 2,
      })),
    ];
    const reportOf = (kept: typeof rows) =>
      buildFindingsReport({
        ...reportInput,
        evidence: undefined,
        requirements: kept.map(({ id, kind }) => ({ id, kind, text: `Fictional ${id}` })),
        coverage: {
          instructionsVersion: null,
          summary: {
            judged: kept.length,
            satisfied: 0,
            notSatisfied: 0,
            invalid: 0,
            unanswered: 0,
          },
          assessments: kept.map(({ id, met }) => ({
            requirementId: id,
            status: met ? ("covered" as const) : ("uncovered" as const),
            basis: "judgement" as const,
            evidence: [],
            rationale: "Fictional.",
          })),
        },
      });
    const both = reportOf(rows);
    expect(both.summary.coverage).toEqual({
      requirements: { covered: 9, total: 10 },
      responsibilities: { covered: 2, total: 6 },
    });
    expect(findingsReportMarkdown(both)).toContain(
      "Requirements covered: 9 of 10. Responsibilities covered: 2 of 6. Relevance is scored on the requirements only.",
    );
    const alone = reportOf(rows.slice(0, 10));
    expect(alone.summary.coverage).toEqual({ requirements: { covered: 9, total: 10 } });
    expect(findingsReportMarkdown(alone)).not.toContain("Responsibilities covered");
  });

  it("summarises the round of the version the review kept (#4007)", () => {
    const [first, second] = record.rounds;
    if (first === undefined || second === undefined) throw new Error("fixture changed");
    const kept = buildFindingsReport({
      ...reportInput,
      record: {
        ...record,
        rounds: [
          { ...first, state: "awaiting-approval" },
          { ...second, state: "passed-over" },
        ],
      },
    });
    expect(kept.summary).toMatchObject({ findings: 2, blocking: 2 });
    expect(kept.findings).toHaveLength(4);
  });

  it("names supporting evidence by reference only", () => {
    expect(report.coverage).toEqual([
      {
        requirementId: "r1",
        text: "Fictional skill",
        kind: "requirement",
        status: "uncovered",
        rationale: "Not shown.",
        evidence: [],
      },
      {
        requirementId: "r2",
        text: "Another skill",
        kind: "responsibility",
        status: "covered",
        rationale: "Shown.",
        evidence: [{ source: "cv.md", lineStart: 3, lineEnd: 5, grade: "supports" }],
      },
    ]);
  });

  it("renders Markdown with escaped table cells", () => {
    const markdown = findingsReportMarkdown(report);
    expect(markdown).toContain("# Findings report: run run-1");
    expect(markdown).toContain("2 findings: 1 blocking, 1 warnings, 1 awaiting a decision.");
    expect(markdown).toContain("No evidence found for: fictional \\| skill");
    expect(markdown).toContain("cv.md l.3-5 (supports)");
    expect(markdown).toContain("no source C:\\\\path.");
    expect(markdown).toContain("## Round 2 findings");
  });

  it("renders CSV that a spreadsheet cannot run as a formula", () => {
    const csv = findingsReportCsv(report).split("\r\n");
    expect(csv[0]).toBe(
      "round,severity,category,code,decision,change,requirementId,sectionId,claimId,message,id,followUp",
    );
    expect(csv).toHaveLength(6);
    expect(csv[4]).toContain("'=SUM(A1) reads weak");
  });

  it("tells omissions apart by the evidence they name (#3471)", () => {
    const omission = (round: number, index: number, chunkId: string) => ({
      id: `run-1:round:${round}:finding:${index}:coverage-omitted-accomplishment`,
      code: "coverage-omitted-accomplishment",
      category: "coverage",
      severity: "error",
      message: `The CV left out "A fictional result" (${chunkId}, Engineer; serves t1). Move: add it.`,
      decision: "pending" as const,
    });
    const omissions = buildFindingsReport({
      record: {
        ...record,
        rounds: [
          { number: 1, state: "revising", findings: [omission(1, 0, "c1"), omission(1, 1, "c2")] },
          { number: 2, state: "awaiting-approval", findings: [omission(2, 0, "c2")] },
        ],
      },
      run: { state: "awaiting-approval", round: 2, updatedAt: "2026-12-04T00:00:00.000Z" },
      generatedAt: "2026-12-04T00:00:00.000Z",
    });
    expect(omissions.rounds[1]).toMatchObject({ number: 2, blocking: 1, gone: 1 });
    expect(omissions.findings.at(-1)?.change).toBe("carried");
  });

  it("carries the run's CV selection by reference, or why it has none (#3544)", () => {
    const run = { state: "awaiting-approval", round: 1, updatedAt: "2026-12-04T00:00:00.000Z" };
    const selected = buildFindingsReport({
      record: {
        ...record,
        cvSelection: {
          status: "selected",
          selection: {
            schemaVersion: 1,
            createdAt: "2026-12-04T00:00:00.000Z",
            ledger: { id: "ledger-1", version: 2 },
            roles: [{ subjectId: "s1", role: "Fictional engineer", undated: false }],
            items: [
              {
                entryId: "e2",
                subjectId: "s1",
                tier: "cut",
                answers: [],
                reason: "Answers no requirement of this job.",
              },
              {
                entryId: "e1",
                subjectId: "s1",
                tier: "must-include",
                answers: [
                  { requirementId: "r1", support: "supports" },
                  { requirementId: "r2", support: "partly-supports" },
                ],
                reason: "Supports a critical or high requirement.",
              },
            ],
            unansweredRequirementIds: ["r3"],
          },
        },
      },
      run,
      generatedAt: "2026-12-04T00:00:00.000Z",
    });
    expect(findingsReportSchema.safeParse(selected).success).toBe(true);
    expect(selected.cvSelection).toMatchObject({
      status: "selected",
      roleOrder: ["s1"],
      items: [
        { entryId: "e2", tier: "cut" },
        { entryId: "e1", supports: ["r1"], partlySupports: ["r2"] },
      ],
    });
    // By reference only: role names stay in the profile, entry words in the ledger.
    expect(JSON.stringify(selected)).not.toContain("Fictional engineer");
    const markdown = findingsReportMarkdown(selected);
    expect(markdown).toContain("## CV selection");
    expect(markdown).toContain("must-include 1, should-include 0, cut 1");
    expect(markdown.indexOf("| e1 |")).toBeLessThan(markdown.indexOf("| e2 |"));

    const none = buildFindingsReport({
      record: { ...record, cvSelection: { status: "none", reason: "stale-ledger" } },
      run,
      generatedAt: "2026-12-04T00:00:00.000Z",
    });
    expect(findingsReportMarkdown(none)).toContain("older profile version");
    expect(buildFindingsReport({ record, run, generatedAt: "x" }).cvSelection).toBeUndefined();
  });
});
