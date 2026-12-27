import type { DraftArtifact } from "@draft-loop/schemas";
import type { RequirementCoverageAssessment, ValidationIssue } from "@draft-loop/validation";

import { COVERAGE_BLOCK_DROPPED_CODE } from "./dropped-coverage.js";

export const COVERAGE_LOST_CODE = "coverage-lost";

const lostCoverageMessage =
  "This requirement was covered in the previous version but is not covered in this one; check that the revision still shows it.";

/**
 * Content-free findings for requirements the previous round's critique found covered, on any
 * basis, that this round's critique no longer finds covered (#1861). The revision-time check only
 * sees blocks the critic cited that disappeared; this one compares the two verdicts, so a reworded
 * block, a word-match requirement or a re-judged one cannot drop out of coverage unannounced. A
 * requirement already reported as dropped by the revision is not reported twice, unless the
 * critic now judges it uncovered. That judgement makes the finding blocking, so a revision cannot
 * lose a requirement unannounced (#3582); a word-match or possible loss stays a warning.
 *
 * Given both drafts, a judgement loss whose covering lines the revision kept word for word is
 * the checker changing its verdict, not the draft losing the proof: it stays a warning (#3929).
 */
export function lostCoverageFindings(input: {
  readonly previous: readonly RequirementCoverageAssessment[] | undefined;
  readonly current: readonly RequirementCoverageAssessment[] | undefined;
  readonly findings: readonly ValidationIssue[];
  /** False when the critic itself weighs what a revision gave up: every loss is then a warning. */
  readonly blocks?: boolean;
  /** The draft the previous critique judged, and the one this critique judged. */
  readonly previousArtifact?: DraftArtifact | undefined;
  readonly currentArtifact?: DraftArtifact | undefined;
}): readonly ValidationIssue[] {
  if (input.previous === undefined || input.current === undefined) return Object.freeze([]);
  const coveredBefore = new Map(
    input.previous
      .filter((assessment) => assessment.status === "covered")
      .map((assessment) => [assessment.requirementId, assessment] as const),
  );
  const keptVerbatim = keptCoveringLines(input.previousArtifact, input.currentArtifact);
  const alreadyReported = new Set(
    input.findings
      .filter((finding) => finding.code === COVERAGE_BLOCK_DROPPED_CODE)
      .map((finding) => finding.requirementId),
  );
  const reported = new Set<string>();
  const findings: ValidationIssue[] = [];
  for (const assessment of input.current) {
    const { requirementId } = assessment;
    if (
      (assessment.status !== "uncovered" && assessment.status !== "needs-judgement") ||
      !coveredBefore.has(requirementId) ||
      (alreadyReported.has(requirementId) &&
        (assessment.status !== "uncovered" || assessment.basis !== "judgement")) ||
      reported.has(requirementId)
    ) {
      continue;
    }
    reported.add(requirementId);
    const lostByJudgement =
      input.blocks !== false &&
      assessment.status === "uncovered" &&
      assessment.basis === "judgement" &&
      !keptVerbatim(coveredBefore.get(requirementId));
    findings.push(
      Object.freeze({
        code: COVERAGE_LOST_CODE,
        category: "coverage",
        severity: lostByJudgement ? "error" : "warning",
        message: lostCoverageMessage,
        requirementId,
      }),
    );
  }
  return Object.freeze(findings);
}

const blockTexts = (artifact: DraftArtifact): ReadonlyMap<string, string> =>
  new Map(
    artifact.sections.flatMap((section) =>
      section.blocks.map((block) => [block.id, block.text.trim()] as const),
    ),
  );

/**
 * Whether every block the previous critique cited as covering a requirement is still in the
 * current draft with the same text, under any id: a revision gives its kept blocks new ids.
 */
function keptCoveringLines(
  previous: DraftArtifact | undefined,
  current: DraftArtifact | undefined,
): (assessment: RequirementCoverageAssessment | undefined) => boolean {
  if (previous === undefined || current === undefined) return () => false;
  const before = blockTexts(previous);
  const now = new Set(blockTexts(current).values());
  return (assessment) => {
    const cited = assessment?.evidence ?? [];
    return (
      cited.length > 0 &&
      cited.every(({ blockId }) => {
        const text = before.get(blockId);
        return text !== undefined && text !== "" && now.has(text);
      })
    );
  };
}

/** The draft the previous round's critique judged: that round's last completed draft or revision. */
export function previousRoundDraft(snapshot: {
  readonly runId: string;
  readonly contextSnapshotId: string;
  readonly round: number;
  readonly executionHistory: readonly {
    readonly runId: string;
    readonly contextSnapshotId: string;
    readonly round: number;
    readonly step: string;
    readonly status: string;
    readonly output?: unknown;
  }[];
}): DraftArtifact | undefined {
  const output = snapshot.executionHistory
    .filter(
      (execution) =>
        execution.runId === snapshot.runId &&
        execution.contextSnapshotId === snapshot.contextSnapshotId &&
        execution.round === snapshot.round - 1 &&
        (execution.step === "author" || execution.step === "revision") &&
        execution.status === "completed" &&
        execution.output !== undefined,
    )
    .at(-1)?.output;
  return typeof output === "object" && output !== null && "sections" in output
    ? (output as DraftArtifact)
    : undefined;
}
