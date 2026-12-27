import type { DraftArtifact, ReadinessRubric } from "@draft-loop/schemas";

import type { Critique, ExecutionRecord } from "./index.js";

/*
 * Reviews that lead to an agreement (#4254).
 *
 * A critic that ends its review with a verdict is read as one side of a conversation: each review
 * after the first gets the points already made, what was answered to each, and the CV they were
 * made on. The rounds then end when the critic would send the CV, or at the round limit, with the
 * points still open left for the person. A critic without a verdict keeps the earlier stop rules.
 */

/** `send`: the critic would send this CV as it is. `not-yet`: a blocking point is still open. */
export type ReviewVerdict = "send" | "not-yet";

/** What was answered to one point of a review. */
export interface PointReply {
  /** The point, in the words of the finding it answers. */
  readonly point: string;
  readonly from: "writer" | "candidate";
  /** Whether the CV was changed for it; false when the point was turned down. */
  readonly done: boolean;
  readonly reason: string;
}

/** One point of an earlier review, with the line it was about as it read then. */
export interface EarlierPoint {
  readonly round: number;
  readonly problem: string;
  readonly blocking: boolean;
  readonly line?: string;
  readonly reply?: PointReply;
}

export interface EarlierReviews {
  /** Every point made so far, oldest first. */
  readonly points: readonly EarlierPoint[];
  /** The CV the last review read. */
  readonly artifact: DraftArtifact;
}

type History = {
  readonly runId: string;
  readonly contextSnapshotId: string;
  readonly round: number;
  readonly executionHistory: readonly ExecutionRecord[];
};

const isDraft = (output: ExecutionRecord["output"]): output is DraftArtifact =>
  typeof output === "object" && output !== null && "sections" in output;

/** The reviews of the rounds before this one; undefined before the first that gave a verdict. */
export function earlierReviews(snapshot: History): EarlierReviews | undefined {
  let draft: DraftArtifact | undefined;
  let artifact: DraftArtifact | undefined;
  const points: EarlierPoint[] = [];
  for (const execution of snapshot.executionHistory) {
    const { runId, contextSnapshotId, round, status, output, pointReplies } = execution;
    if (
      runId !== snapshot.runId ||
      contextSnapshotId !== snapshot.contextSnapshotId ||
      round > snapshot.round ||
      status !== "completed" ||
      output === undefined
    ) {
      continue;
    }
    if (isDraft(output)) {
      draft = output;
      const replies = new Map(pointReplies?.map((reply) => [reply.point, reply]));
      for (const [index, point] of points.entries()) {
        const reply = replies.get(point.problem);
        // A point made again in the same words keeps the answer each round gave it.
        if (reply !== undefined && point.reply === undefined) points[index] = { ...point, reply };
      }
      continue;
    }
    if (output.verdict === undefined || draft === undefined || round === snapshot.round) continue;
    artifact = draft;
    const blockOf = new Map(draft.claims.map(({ id, blockId }) => [id, blockId]));
    const texts = new Map(
      draft.sections.flatMap(({ blocks }) => blocks.map(({ id, text }) => [id, text])),
    );
    for (const { message, severity, claimId } of output.findings) {
      const line = claimId === undefined ? undefined : texts.get(blockOf.get(claimId) ?? "");
      points.push({
        round,
        problem: message,
        blocking: severity === "error",
        ...(line === undefined ? {} : { line }),
      });
    }
  }
  return artifact === undefined ? undefined : { points, artifact };
}

const wordsOf = ({ sections }: DraftArtifact): string =>
  JSON.stringify(sections.map(({ title, blocks }) => [title, ...blocks.map(({ text }) => text)]));

/** A requirement no line covers: the person's to accept as a gap, since no rewrite can prove it. */
const gapCode = "uncovered-requirement";

export interface ReviewAgreement {
  /**
   * `agreed`: the critic would send the CV and nothing blocks it. `gaps-only`: it would, and only
   * requirements the evidence does not cover are left, for the person to accept. `open`: a point
   * is left for the writer.
   */
  readonly outcome: "agreed" | "gaps-only" | "open";
  /** No word of the CV changed since the last review, so another round would repeat it. */
  readonly unchanged: boolean;
  /** The first review would send the CV and still gives advice, which the writer has not read. */
  readonly adviceUnread: boolean;
}

/** What a review's verdict means for the rounds, or undefined when the critic gives none. */
export function reviewAgreement(
  verdict: Critique["verdict"],
  snapshot: History & { readonly artifact: DraftArtifact | null },
  findings: readonly { readonly code: string; readonly severity: string }[],
  /** The points of this review alone, blocking or not. */
  points: readonly unknown[] = [],
): ReviewAgreement | undefined {
  if (verdict === undefined) return undefined;
  const blockers = findings.filter(({ severity }) => severity === "error");
  const before = earlierReviews(snapshot)?.artifact;
  return {
    outcome:
      verdict !== "send" || blockers.some(({ code }) => code !== gapCode)
        ? "open"
        : blockers.length === 0
          ? "agreed"
          : "gaps-only",
    unchanged:
      before !== undefined &&
      snapshot.artifact !== null &&
      wordsOf(before) === wordsOf(snapshot.artifact),
    adviceUnread: verdict === "send" && before === undefined && points.length > 0,
  };
}

/**
 * The scores a CV has to reach. A critic that would send the CV weighed the whole job, so the
 * share of requirements the CV covers no longer decides: a posting lists more than one person has
 * done, and a gap the critic reports still blocks as a finding (#4260).
 */
export function rubricAfterVerdict(
  rubric: ReadinessRubric,
  verdict: Critique["verdict"],
): ReadinessRubric {
  return verdict === "send" ? { ...rubric, relevance: 0 } : rubric;
}
