import {
  type FindingsReport,
  type FindingsReportCoverage,
  type FindingsReportCvSelection,
  type FindingsReportFinding,
  findingsReportVersion,
} from "@draft-loop/schemas/findings-report";
import type { RunRecord } from "@draft-loop/schemas/run-record";
import type { RunRequirementEvidence } from "@draft-loop/schemas/run-requirement-evidence";
import type { ReviewCoverageView } from "@draft-loop/ui/coverage-contract";

import { findingKeys, followUpOf, type RoundDraft } from "./finding-follow-up.js";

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
  /** Each round's draft, to tell a corrected line from one that stands (#4178). */
  readonly drafts?: readonly RoundDraft[] | undefined;
  readonly generatedAt: string;
}

/** Stored findings are `error` or `warning`; an `error` blocks approval (#3470). */
function isBlocking(finding: { readonly severity: string }): boolean {
  return finding.severity === "error";
}

/** Findings that answer to the same first key are one finding. */
const distinct = (entries: readonly { readonly keys: readonly string[] }[]): number =>
  new Set(entries.map(({ keys }) => keys[0])).size;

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

/** Requirements and responsibilities counted apart: relevance is scored on the first (#4170). */
function coverageCounts(
  rows: readonly FindingsReportCoverage[],
): FindingsReport["summary"]["coverage"] {
  if (rows.every(({ status }) => status === undefined)) return undefined;
  const tally = (kept: readonly FindingsReportCoverage[]) => ({
    covered: kept.filter(({ status }) => status === "covered").length,
    total: kept.length,
  });
  const responsibilities = rows.filter(({ kind }) => kind === "responsibility");
  return {
    requirements: tally(rows.filter(({ kind }) => kind !== "responsibility")),
    ...(responsibilities.length === 0 ? {} : { responsibilities: tally(responsibilities) }),
  };
}

/** The run's selection by reference only (#3544); the ledger keeps the words. */
function cvSelectionRow(record: RunRecord): FindingsReportCvSelection | undefined {
  const recorded = record.cvSelection;
  if (recorded === undefined) return undefined;
  if (recorded.status === "none") return { status: "none", reason: recorded.reason };
  const { selection } = recorded;
  const answered = (item: (typeof selection.items)[number], support: string) =>
    item.answers
      .filter((answer) => answer.support === support)
      .map((answer) => answer.requirementId);
  return {
    status: "selected",
    ledger: { id: selection.ledger.id, version: selection.ledger.version },
    roleOrder: selection.roles.map(({ subjectId }) => subjectId),
    items: selection.items.map((item) => ({
      entryId: item.entryId,
      subjectId: item.subjectId,
      tier: item.tier,
      supports: answered(item, "supports"),
      partlySupports: answered(item, "partly-supports"),
      reason: item.reason,
    })),
    unansweredRequirementIds: [...selection.unansweredRequirementIds],
  };
}

/**
 * A run's findings report (#3421) at the moment it is made. The summary counts the latest round
 * that has findings, as the Findings tab does; the findings list keeps every round.
 */
export function buildFindingsReport(input: FindingsReportInput): FindingsReport {
  const rounds = [...input.record.rounds].sort((left, right) => left.number - right.number);
  const findings: FindingsReportFinding[] = [];
  const roundRows: FindingsReport["rounds"] = [];
  const drafts = input.drafts ?? [];
  let previous: { readonly keys: readonly string[]; readonly index: number }[] = [];
  for (const round of rounds) {
    const raised = round.findings.map((finding) => findingKeys(finding, drafts));
    const now = new Set(raised.flat());
    const before = new Set(previous.flatMap(({ keys }) => keys));
    const gone = previous.filter(({ keys }) => !keys.some((key) => now.has(key)));
    if (round.findings.length > 0) {
      for (const { index } of previous) {
        const finding = findings[index] as FindingsReportFinding;
        const left = gone.some((entry) => entry.index === index);
        const followUp = left ? followUpOf(finding, drafts, round.number) : "raised-again";
        findings[index] = { ...finding, followUp };
      }
    }
    const unchanged = gone.filter(({ index }) => findings[index]?.followUp === "text-unchanged");
    roundRows.push({
      number: round.number,
      state: round.state,
      findings: round.findings.length,
      blocking: round.findings.filter(isBlocking).length,
      gone: distinct(gone),
      ...(input.drafts === undefined ? {} : { goneTextUnchanged: distinct(unchanged) }),
    });
    const start = findings.length;
    for (const [index, finding] of round.findings.entries()) {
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
        change: raised[index]?.some((key) => before.has(key)) ? "carried" : "new",
      });
    }
    if (round.findings.length > 0) {
      previous = raised.map((keys, index) => ({ keys, index: start + index }));
    }
  }
  // A review that kept an earlier version is summed up by that version's round (#4007).
  const latest =
    [...rounds]
      .reverse()
      .find((round) => round.findings.length > 0 && round.state !== "passed-over")?.findings ?? [];
  const blocking = latest.filter(isBlocking).length;
  const cvSelection = cvSelectionRow(input.record);
  const coverage = coverageRows(input);
  const covered = coverageCounts(coverage);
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
      ...(covered === undefined ? {} : { coverage: covered }),
    },
    coverage,
    rounds: roundRows,
    findings,
    ...(cvSelection === undefined ? {} : { cvSelection }),
  };
}

const absenceText: Record<
  Extract<FindingsReportCvSelection, { status: "none" }>["reason"],
  string
> = {
  "no-profile": "the run did not use a reviewed career profile",
  "no-requirements": "the job has no requirements",
  "no-ledger": "the profile has no accomplishment ledger",
  "stale-ledger": "the ledger belongs to an older profile version",
  "storage-unavailable": "ledgers cannot be read here",
  failed: "the selection step failed",
};

function cvSelectionMarkdown(selection: FindingsReportCvSelection): string[] {
  const lines = ["", "## CV selection", ""];
  if (selection.status === "none") {
    lines.push(`No selection: ${absenceText[selection.reason]}.`);
    return lines;
  }
  const tiers = ["must-include", "should-include", "cut"] as const;
  const counts = tiers.map(
    (tier) => `${tier} ${selection.items.filter((item) => item.tier === tier).length}`,
  );
  lines.push(
    `From ledger ${selection.ledger.id} version ${selection.ledger.version}: ${counts.join(", ")}.`,
  );
  if (selection.unansweredRequirementIds.length > 0) {
    lines.push(`Requirements nothing answers: ${selection.unansweredRequirementIds.join(", ")}.`);
  }
  lines.push(
    "",
    "| Entry | Role | Tier | Supports | Partly supports | Reason |",
    "| --- | --- | --- | --- | --- | --- |",
  );
  const ordered = [...selection.items].sort(
    (left, right) => tiers.indexOf(left.tier) - tiers.indexOf(right.tier),
  );
  for (const item of ordered) {
    lines.push(
      `| ${cell(item.entryId)} | ${cell(item.subjectId)} | ${item.tier} | ${cell(item.supports.join(", "))} | ${cell(item.partlySupports.join(", "))} | ${cell(item.reason)} |`,
    );
  }
  return lines;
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

function coverageCountLines(counts: FindingsReport["summary"]["coverage"]): string[] {
  if (counts === undefined) return [];
  const { requirements, responsibilities } = counts;
  const line = `Requirements covered: ${requirements.covered} of ${requirements.total}.`;
  return responsibilities === undefined
    ? [line, ""]
    : [
        `${line} Responsibilities covered: ${responsibilities.covered} of ${responsibilities.total}. Relevance is scored on the requirements only.`,
        "",
      ];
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
      ...coverageCountLines(summary.coverage),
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
    "| Round | State | Findings | Blocking | Not raised again | of which text unchanged |",
    "| --- | --- | --- | --- | --- | --- |",
  );
  for (const round of report.rounds) {
    lines.push(
      `| ${round.number} | ${cell(round.state)} | ${round.findings} | ${round.blocking} | ${round.gone} | ${round.goneTextUnchanged ?? "not known"} |`,
    );
  }
  lines.push(
    "",
    "A finding that is not raised again is not proof of a correction: check the lines whose text is unchanged.",
  );
  if (report.cvSelection !== undefined) lines.push(...cvSelectionMarkdown(report.cvSelection));
  for (const round of report.rounds) {
    const own = report.findings.filter((finding) => finding.round === round.number);
    if (own.length === 0) continue;
    lines.push("", `## Round ${round.number} findings`, "");
    lines.push(
      "| Severity | Category | Code | Decision | Change | Next round | Target | Message |",
      "| --- | --- | --- | --- | --- | --- | --- | --- |",
    );
    const ordered = [...own].sort(
      (left, right) => Number(isBlocking(right)) - Number(isBlocking(left)),
    );
    for (const finding of ordered) {
      const target = [finding.requirementId, finding.sectionId, finding.claimId]
        .filter((value) => value !== undefined)
        .join(", ");
      lines.push(
        `| ${cell(finding.severity)} | ${cell(finding.category)} | ${cell(finding.code)} | ${cell(finding.decision)} | ${finding.change} | ${cell(finding.followUp)} | ${cell(target)} | ${cell(finding.message)} |`,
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
  "followUp",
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
