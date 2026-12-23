import { scoreCasePackDraft } from "@draft-loop/evaluations";
import { keptVersion, roundsUsed } from "@draft-loop/orchestrator";
import { renderMarkdown } from "@draft-loop/rendering";
import type { DraftArtifact } from "@draft-loop/schemas";

import { type BenchCase, type BenchJob, benchCasePack, benchSubjects } from "./case.js";
import type { BenchReviewResult } from "./review.js";

/*
 * What one review ended with, as counts and case ids that are stable from one run to the next.
 * Two outcomes can be compared member by member, so a pipeline change shows as a short diff.
 */

export interface BenchOutcome {
  readonly state: string;
  /** The failure the review stopped on, or null. */
  readonly error: string | null;
  readonly rounds: number;
  /** The earlier version the review kept over its last one; null when it ended on the last. */
  readonly keptVersion: number | null;
  /** Author calls that failed, by the first problem each one reports. */
  readonly failedAuthorCalls: readonly string[];
  /** How each finished revision was made. */
  readonly revisions: readonly string[];
  readonly blocking: Readonly<Record<string, number>>;
  readonly warnings: Readonly<Record<string, number>>;
  readonly accomplishments: string;
  readonly requirements: string;
  readonly roles: string;
  readonly rolesOutOfOrder: number;
  /** Accomplishments under a role or project they do not belong to, or under none. */
  readonly misplaced: readonly string[];
  readonly missed: readonly string[];
  readonly sections: readonly string[];
  readonly words: number;
  readonly calls: Readonly<Record<string, number>>;
}

function counted(values: readonly string[]): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const value of [...values].sort()) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

/** Walks the draft's lines and names the accomplishments that sit below another heading. */
function misplacedAccomplishments(value: BenchCase, artifact: DraftArtifact): readonly string[] {
  const subjects = benchSubjects(value);
  const misplaced = new Set<string>();
  for (const section of artifact.sections) {
    if (section.kind === "summary") continue;
    let current: string | undefined;
    for (const block of section.blocks) {
      const heading = subjects.find(({ placing }) => block.text.startsWith(placing[0] ?? "\n"));
      if (heading !== undefined) current = heading.id;
      for (const subject of subjects) {
        for (const { id, text } of subject.accomplishments) {
          if (block.text.includes(text) && subject.id !== current) misplaced.add(id);
        }
      }
    }
  }
  return [...misplaced].sort();
}

/** The draft as a person would export it. */
export function outcomeDraft(result: BenchReviewResult): string {
  return result.run.artifact === null ? "" : renderMarkdown(result.run.artifact);
}

export function benchOutcome(
  value: BenchCase,
  job: BenchJob,
  result: BenchReviewResult,
): BenchOutcome {
  const { run } = result;
  const draft = outcomeDraft(result);
  const score = scoreCasePackDraft({ pack: benchCasePack(value, job), draftMarkdown: draft });
  const authorCalls = run.executionHistory.filter(({ step }) => step !== "critic");
  const codes = (severity: string) =>
    counted(
      run.findings.filter((finding) => finding.severity === severity).map(({ code }) => code),
    );
  return {
    state: run.state,
    error: run.lastError?.code ?? null,
    rounds: roundsUsed(run),
    keptVersion: keptVersion(run)?.version ?? null,
    failedAuthorCalls: authorCalls
      .filter(({ status }) => status === "failed")
      .map(
        ({ diagnosticCounts, errorCode }) =>
          // The proposed_* counts are the draft's size, not a problem with it.
          diagnosticCounts?.find(({ code }) => !code.startsWith("proposed_"))?.code ??
          errorCode ??
          "unknown",
      ),
    revisions: authorCalls.flatMap(({ revisionMode }) => revisionMode ?? []),
    blocking: codes("error"),
    warnings: codes("warning"),
    accomplishments: `${score.accomplishments.stated}/${score.accomplishments.total}`,
    requirements: `${score.requirements.met}/${score.requirements.total}`,
    roles: `${score.roles.present}/${score.roles.total}`,
    rolesOutOfOrder: score.roles.outOfOrder,
    misplaced: run.artifact === null ? [] : misplacedAccomplishments(value, run.artifact),
    missed: score.missed.accomplishments,
    sections: run.artifact?.sections.map(({ title }) => title) ?? [],
    words: draft.split(/\s+/u).filter(Boolean).length,
    calls: counted(result.calls.map(({ outputName }) => outputName)),
  };
}

/** The members that differ between two outcomes, one readable line each. */
export function outcomeChanges(
  before: BenchOutcome | undefined,
  after: BenchOutcome,
): readonly string[] {
  if (before === undefined) return ["not in the baseline"];
  return (Object.keys(after) as (keyof BenchOutcome)[]).flatMap((key) => {
    const [old, now] = [JSON.stringify(before[key]), JSON.stringify(after[key])];
    return old === now ? [] : [`${key}: ${old} -> ${now}`];
  });
}
