import type { ReadinessStopReason } from "@draft-loop/evaluations";
import type { DraftArtifact } from "@draft-loop/schemas";
import type { ValidationIssue } from "@draft-loop/validation";

/**
 * Stop reasons an autopilot run keeps revising through.
 *
 * Blocking findings and a stalled score are feedback the author can act on in
 * the next revision. Readiness and the round limit still stop the run.
 */
const autopilotContinuableStops: ReadonlySet<ReadinessStopReason> = new Set([
  "blocked-findings",
  "stable-convergence",
]);

export interface AutopilotConflicts {
  /** Claims the critic or validation marked as disputed. */
  readonly disputedClaims: number;
  /** Blocking findings that say the draft contradicts the candidate's materials. */
  readonly factualityErrors: number;
}

/**
 * Count what only the candidate can settle: disputed claims and blocking
 * factuality findings, such as a date or metric that disagrees with the source.
 */
export function autopilotConflicts(
  artifact: Pick<DraftArtifact, "claims"> | null,
  findings: readonly Pick<ValidationIssue, "severity" | "category">[],
): AutopilotConflicts {
  return {
    disputedClaims: artifact?.claims.filter((claim) => claim.status === "disputed").length ?? 0,
    factualityErrors: findings.filter(
      (finding) => finding.severity === "error" && finding.category === "factuality",
    ).length,
  };
}

export function hasAutopilotConflict(conflicts: AutopilotConflicts): boolean {
  return conflicts.disputedClaims > 0 || conflicts.factualityErrors > 0;
}

/** The round whose conflicts Autopilot revises once before it pauses on them. */
const firstRound = 1;

export type AutopilotDecision = "continue" | "pause-on-conflict" | "pause-on-persisting" | "stop";

/**
 * Whether an autopilot run revises again instead of pausing for the candidate.
 *
 * It continues only below the round limit, so the last round always ends in
 * review rather than in an empty round past the limit. A blocking finding that
 * persisted from the previous round pauses a run that would otherwise have
 * continued. A conflict gets one revision first: in the first round the writer
 * revises to bring the claim back in line with the evidence, and a conflict
 * from the second round on pauses. A persisting finding is the more specific
 * reason.
 *
 * With a critic that gives a verdict (#4254), the writer may answer a point with a reason and the
 * critic may maintain it, so neither pauses the run. It pauses when a round changed no word of the
 * CV and the critic still would not send it: another round would repeat the same exchange.
 */
export function autopilotDecision(input: {
  readonly stopReason: ReadinessStopReason;
  readonly round: number;
  readonly maxRounds: number;
  readonly conflicts: AutopilotConflicts;
  /** Blocking findings that blocked this round and the one before, matched exactly. */
  readonly persistingFindings?: number;
  /** Set when the critic ends its reviews with a verdict, so the two agents may discuss. */
  readonly agreement?: { readonly unchanged: boolean };
}): AutopilotDecision {
  if (!autopilotContinuableStops.has(input.stopReason) || input.round >= input.maxRounds) {
    return "stop";
  }
  if (input.agreement !== undefined) {
    return input.agreement.unchanged ? "pause-on-persisting" : "continue";
  }
  if ((input.persistingFindings ?? 0) > 0) return "pause-on-persisting";
  return hasAutopilotConflict(input.conflicts) && input.round > firstRound
    ? "pause-on-conflict"
    : "continue";
}
