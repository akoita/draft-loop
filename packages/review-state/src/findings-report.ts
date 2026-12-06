import { omissionEvidenceId } from "@draft-loop/orchestrator";
import {
  type FindingsReport,
  type FindingsReportCoverage,
  type FindingsReportFinding,
  findingsReportVersion,
} from "@draft-loop/schemas/findings-report";
import type { RunRecord, RunRecordFinding } from "@draft-loop/schemas/run-record";
import type { RunRequirementEvidence } from "@draft-loop/schemas/run-requirement-evidence";
import type { ReviewCoverageView } from "@draft-loop/ui/coverage-contract";

/** What a findings report is built from: reads the API already makes, nothing new is recorded. */
export interface FindingsReportInput {
  readonly record: RunRecord;
  readonly run: { readonly state: string; readonly round: number; readonly updatedAt: string };
  readonly models?:
    | {
        readonly author: { readonly company: string; readonly modelId: string };
        readonly critic: { readonly company: string; readonly modelId: string };
      }
    | undefined;
  readonly requirements?:
    | readonly { readonly id: string; readonly text: string; readonly kind?: string }[]
    | undefined;
  readonly coverage?: ReviewCoverageView | null | undefined;
  readonly evidence?: RunRequirementEvidence | undefined;
  readonly generatedAt: string;
}

/**
 * A finding's target: the same code on the same requirement, section and claim, or for an
 * omission the evidence chunk it names (#3471).
 */
function findingKey(finding: RunRecordFinding): string {
  return [
    finding.code,
    finding.requirementId,
    finding.sectionId,
    finding.claimId,
    omissionEvidenceId(finding),
  ].join("|");
}

/** Stored findings are `error` or `warning`; an `error` blocks approval (#3470). */
function isBlocking(finding: { readonly severity: string }): boolean {
  return finding.severity === "error";
}

function count<Key extends string>(keys: readonly Key[]): Record<Key, number> {
  const counts = {} as Record<Key, number>;
  for (const key of keys) counts[key] = (counts[key] ?? 0) + 1;
  return counts;
}

function coverageRows(input: FindingsReportInput): FindingsReportCoverage[] {
  const assessments = new Map(
    (input.coverage?.assessments ?? []).map((assessment) => [assessment.requirementId, assessment]),
  );
  const mapped = new Map(
    (input.evidence?.requirements ?? []).map((entry) => [entry.requirementId, entry]),
  );
  const ids = [
    ...(input.requirements ?? []).map(({ id }) => id),
    ...assessments.keys(),
    ...mapped.keys(),
  ];
  const texts = new Map((input.requirements ?? []).map((entry) => [entry.id, entry]));
  return [...new Set(ids)].map((requirementId) => {
    const assessment = assessments.get(requirementId);
    const requirement = texts.get(requirementId);
    const text =
      requirement?.text ?? assessment?.requirementText ?? mapped.get(requirementId)?.text;
    const kind = requirement?.kind ?? assessment?.kind;
    const evidence = (mapped.get(requirementId)?.candidates ?? [])
      .filter(({ grade }) => grade === undefined || grade !== "does-not-support")
      .map(({ source, lineStart, lineEnd, grade }) => ({
        ...(source === undefined ? {} : { source }),
        ...(lineStart === undefined ? {} : { lineStart }),
        ...(lineEnd === undefined ? {} : { lineEnd }),
        ...(grade === undefined ? {} : { grade }),
      }));
    return {
      requirementId,
      ...(text === undefined ? {} : { text }),
      ...(kind === undefined ? {} : { kind }),
      ...(assessment === undefined
        ? {}
        : { status: assessment.status, rationale: assessment.rationale }),
      evidence,
    };
  });
}

/**
 * A run's findings report (#3421) at the moment it is made. The summary counts the latest round
 * that has findings, as the Findings tab does; the findings list keeps every round.
 */
export function buildFindingsReport(input: FindingsReportInput): FindingsReport {
  const rounds = [...input.record.rounds].sort((left, right) => left.number - right.number);
  const findings: FindingsReportFinding[] = [];
  const roundRows: FindingsReport["rounds"] = [];
  let previous = new Set<string>();
  for (const round of rounds) {
    const keys = new Set(round.findings.map(findingKey));
    for (const finding of round.findings) {
      findings.push({
        round: round.number,
        id: finding.id,
        severity: finding.severity,
        category: finding.category,
        code: finding.code,
        message: finding.message,
        decision: finding.decision,
        ...(finding.requirementId === undefined ? {} : { requirementId: finding.requirementId }),
        ...(finding.sectionId === undefined ? {} : { sectionId: finding.sectionId }),
        ...(finding.claimId === undefined ? {} : { claimId: finding.claimId }),
        change: previous.has(findingKey(finding)) ? "carried" : "new",
      });
    }
    roundRows.push({
      number: round.number,
      state: round.state,
      findings: round.findings.length,
      blocking: round.findings.filter(isBlocking).length,
      gone: [...previous].filter((key) => !keys.has(key)).length,
    });
    if (round.findings.length > 0) previous = keys;
  }
  const latest = [...rounds].reverse().find((round) => round.findings.length > 0)?.findings ?? [];
  const blocking = latest.filter(isBlocking).length;
  return {
    version: findingsReportVersion,
    runId: input.record.runId,
    generatedAt: input.generatedAt,
    run: { state: input.run.state, round: input.run.round, updatedAt: input.run.updatedAt },
    models:
      input.models === undefined
        ? null
        : {
            author: { company: input.models.author.company, modelId: input.models.author.modelId },
            critic: { company: input.models.critic.company, modelId: input.models.critic.modelId },
          },
    promptVersions: input.record.promptVersions,
    summary: {
      findings: latest.length,
      blocking,
      warnings: latest.length - blocking,
      open: latest.filter(({ decision }) => decision === "pending").length,
      decisions: count(latest.map(({ decision }) => decision)),
      categories: count(latest.map(({ category }) => category)),
    },
    coverage: coverageRows(input),
    rounds: roundRows,
    findings,
  };
}

/** One line of a Markdown table cell: backslashes and pipes escaped, line breaks folded. */
function cell(value: string | number | undefined): string {
  return String(value ?? "")
    .replaceAll("\\", "\\\\")
    .replaceAll("|", "\\|")
    .replace(/\r?\n/gu, " ")
    .trim();
}

function evidenceText(row: FindingsReportCoverage): string {
  if (row.evidence.length === 0) return "none found";
  return row.evidence
    .map(({ source, lineStart, lineEnd, grade }) => {
      const lines =
        lineStart === undefined
          ? ""
          : lineEnd === undefined || lineEnd === lineStart
            ? ` l.${lineStart}`
            : ` l.${lineStart}-${lineEnd}`;
      return `${source ?? "source"}${lines}${grade === undefined ? "" : ` (${grade})`}`;
    })
    .join("; ");
}

/** The report as Markdown, to read or paste into a chat. */
export function findingsReportMarkdown(report: FindingsReport): string {
  const lines: string[] = [];
  lines.push(`# Findings report: run ${report.runId}`, "");
  lines.push(
    `Made at ${report.generatedAt}, while the run was \`${report.run.state}\` in round ${report.run.round}. It shows the run at that moment.`,
    "",
  );
  if (report.models !== null) {
    lines.push(
      `- Author: ${report.models.author.company} ${report.models.author.modelId}`,
      `- Critic: ${report.models.critic.company} ${report.models.critic.modelId}`,
    );
  }
  if (report.promptVersions !== null) {
    lines.push(
      `- Prompt versions: author ${report.promptVersions.author}, critic ${report.promptVersions.critic}`,
    );
  }
  const { summary } = report;
  lines.push("", "## Summary of the latest round", "");
  lines.push(
    `${summary.findings} findings: ${summary.blocking} blocking, ${summary.warnings} warnings, ${summary.open} awaiting a decision.`,
    "",
  );
  const decisions = Object.entries(summary.decisions);
  if (decisions.length > 0) {
    lines.push(`Decisions: ${decisions.map(([name, total]) => `${name} ${total}`).join(", ")}.`);
  }
  const categories = Object.entries(summary.categories);
  if (categories.length > 0) {
    lines.push(`Categories: ${categories.map(([name, total]) => `${name} ${total}`).join(", ")}.`);
  }
  if (report.coverage.length > 0) {
    lines.push(
      "",
      "## Coverage",
      "",
      "| Requirement | Kind | Status | Evidence |",
      "| --- | --- | --- | --- |",
    );
    for (const row of report.coverage) {
      lines.push(
        `| ${cell(row.text ?? row.requirementId)} | ${cell(row.kind)} | ${cell(row.status ?? "not judged")} | ${cell(evidenceText(row))} |`,
      );
    }
  }
  lines.push(
    "",
    "## Rounds",
    "",
    "| Round | State | Findings | Blocking | Gone since the round before |",
    "| --- | --- | --- | --- | --- |",
  );
  for (const round of report.rounds) {
    lines.push(
      `| ${round.number} | ${cell(round.state)} | ${round.findings} | ${round.blocking} | ${round.gone} |`,
    );
  }
  for (const round of report.rounds) {
    const own = report.findings.filter((finding) => finding.round === round.number);
    if (own.length === 0) continue;
    lines.push("", `## Round ${round.number} findings`, "");
    lines.push(
      "| Severity | Category | Code | Decision | Change | Target | Message |",
      "| --- | --- | --- | --- | --- | --- | --- |",
    );
    const ordered = [...own].sort(
      (left, right) => Number(isBlocking(right)) - Number(isBlocking(left)),
    );
    for (const finding of ordered) {
      const target = [finding.requirementId, finding.sectionId, finding.claimId]
        .filter((value) => value !== undefined)
        .join(", ");
      lines.push(
        `| ${cell(finding.severity)} | ${cell(finding.category)} | ${cell(finding.code)} | ${cell(finding.decision)} | ${finding.change} | ${cell(target)} | ${cell(finding.message)} |`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

const csvColumns = [
  "round",
  "severity",
  "category",
  "code",
  "decision",
  "change",
  "requirementId",
  "sectionId",
  "claimId",
  "message",
  "id",
] as const satisfies readonly (keyof FindingsReportFinding)[];

/** One CSV field: quoted when needed, and never read as a formula by a spreadsheet. */
function csvField(value: string | number | undefined): string {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/u.test(text)) text = `'${text}`;
  return /[",\r\n]/u.test(text) ? `"${text.replace(/"/gu, '""')}"` : text;
}

/** The findings as CSV, one row per finding per round, for a spreadsheet. */
export function findingsReportCsv(report: FindingsReport): string {
  const rows = [csvColumns.join(",")];
  for (const finding of report.findings) {
    rows.push(csvColumns.map((column) => csvField(finding[column])).join(","));
  }
  return `${rows.join("\r\n")}\r\n`;
}
