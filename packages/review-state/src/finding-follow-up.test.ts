import type { RunSnapshot } from "@draft-loop/orchestrator";
import type { RunRecord } from "@draft-loop/schemas/run-record";
import { describe, expect, it } from "vitest";

import { roundDrafts } from "./finding-follow-up.js";
import { buildFindingsReport, findingsReportMarkdown } from "./findings-report.js";

type Draft = NonNullable<RunSnapshot["artifact"]>;

const flagged = "Développe des services dans PostgreSQL, Le traitement est rejouable.";
const kept = "Conçoit le module de réservation de Northwind.";

/** A draft whose ids differ in every version, as the writer's do. */
function draft(version: number, summary: string, lines: readonly string[]): Draft {
  const block = (text: string, id: string) => ({ id, type: "bullet", text, claimIds: [`c-${id}`] });
  const sections = [
    { kind: "summary", title: "Résumé", blocks: [block(summary, `v${version}-s`)] },
    {
      kind: "experience",
      title: "Expérience",
      blocks: lines.map((text, at) => block(text, `v${version}-e${at}`)),
    },
  ].map((section, order) => ({ ...section, order, id: `v${version}-section-${order}` }));
  const claims = sections.flatMap(({ id, blocks }) =>
    blocks.map((b) => ({ id: `c-${b.id}`, blockId: b.id, sectionId: id, text: b.text })),
  );
  return { version, language: "fr", sections, claims } as unknown as Draft;
}

const finding = (id: string, code: string, target: object, message = "Fictional message.") => ({
  id,
  code,
  category: "quality",
  severity: "warning",
  message,
  decision: "pending" as const,
  ...target,
});

const executions = [
  [1, "author", draft(1, "Ingénieure logicielle.", [flagged, kept, "Teste.", "Ligne retirée."])],
  [
    2,
    "revision",
    draft(2, "Ingénieure logicielle senior.", [flagged, kept, "Teste chaque version."]),
  ],
].map(([round, step, output]) => ({ round, step, output }));
const drafts = roundDrafts({ executionHistory: executions } as unknown as RunSnapshot);

function reportOf(first: ReturnType<typeof finding>[], second: ReturnType<typeof finding>[]) {
  return buildFindingsReport({
    record: {
      runId: "run-1",
      applicationPlan: null,
      promptVersions: null,
      writerCalls: [],
      rounds: [
        { number: 1, state: "revising", findings: first },
        { number: 2, state: "awaiting-approval", findings: second },
      ],
    } as unknown as RunRecord,
    run: { state: "awaiting-approval", round: 2, updatedAt: "2026-12-04T00:00:00.000Z" },
    drafts,
    generatedAt: "2026-12-04T01:00:00.000Z",
  });
}

describe("what became of a finding", () => {
  const report = reportOf(
    [
      finding("stands", "punctuation", { claimId: "c-v1-e0" }),
      finding("raised", "weak-verb", { claimId: "c-v1-e1" }),
      finding("rewritten", "vague", { claimId: "c-v1-e2" }),
      finding("removed", "vague", { claimId: "c-v1-e3" }),
      finding("section", "wrong-language", { sectionId: "v1-section-0" }),
      finding(
        "quoted",
        "comma",
        { sectionId: "v1-section-1" },
        "Fix « PostgreSQL, Le traitement ».",
      ),
      finding("nowhere", "format", {}),
    ],
    [finding("raised-2", "weak-verb", { claimId: "c-v2-e1" })],
  );
  const followUps = Object.fromEntries(report.findings.map(({ id, followUp }) => [id, followUp]));

  it("tells an unchanged line from a corrected one, whatever its ids", () => {
    expect(followUps).toEqual({
      stands: "text-unchanged",
      raised: "raised-again",
      rewritten: "text-changed",
      removed: "text-changed",
      section: "not-raised",
      quoted: "text-unchanged",
      nowhere: "not-raised",
      "raised-2": undefined,
    });
    expect(report.findings.at(-1)?.change).toBe("carried");
    expect(report.rounds[1]).toMatchObject({ gone: 6, goneTextUnchanged: 2 });
  });

  it("says in the Markdown that silence is not a correction", () => {
    const markdown = findingsReportMarkdown(report);
    expect(markdown).toContain("| 2 | awaiting-approval | 1 | 0 | 6 | 2 |");
    expect(markdown).toContain("not proof of a correction");
  });

  it("carries a finding whose line was reworded in place", () => {
    const again = reportOf(
      [finding("first", "vague", { claimId: "c-v1-e2" })],
      [finding("second", "vague", { claimId: "c-v2-e2" })],
    );
    expect(again.findings.map(({ change }) => change)).toEqual(["new", "carried"]);
    expect(again.rounds[1]).toMatchObject({ gone: 0, goneTextUnchanged: 0 });
  });
});
