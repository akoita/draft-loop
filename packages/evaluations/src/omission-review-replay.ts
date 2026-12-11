/*
 * An offline comparison of an incremental omission review against the full second pass (#3789).
 * The critic's omission check resends the draft and its themes with every slice of evidence, on
 * every round, though a revision often changes only a few claims. This replays both paths over
 * frozen fictional drafts and recorded synthetic verdicts, so the trade can be judged before any
 * production change: how many calls and how much input each path sends, which actionable
 * omissions each finds, which material ones the incremental path misses, and which it repeats.
 *
 * Every number here is SIMULATED from sizes and recorded verdicts; none is a measured cost or
 * latency. Production behaviour is unchanged. A rollout needs separate evidence that critical
 * recall and the factual checks hold on real runs.
 */

/** One evidence item the check can read, with its size and whether the plan cites it. */
export interface ReplayEvidence {
  readonly id: string;
  readonly characters: number;
  readonly inPlan: boolean;
  /** A priority requirement this item is the evidence for, when it is one. */
  readonly priorityRequirementId?: string;
}

/** One revision to compare: the draft before and after, as claim -> cited evidence ids. */
export interface ReplayRound {
  readonly draftCharacters: number;
  readonly themeCharacters: number;
  readonly before: Readonly<Record<string, readonly string[]>>;
  readonly after: Readonly<Record<string, readonly string[]>>;
  /** Evidence ids the previous round reported as omitted. */
  readonly priorOmissions: readonly string[];
  /** Priority requirements no claim of `after` answers. */
  readonly uncoveredPriorities: readonly string[];
  /** Anything that invalidates reuse: source permissions, brief, plan, prompt or model. */
  readonly changed: readonly ("permissions" | "brief" | "plan" | "prompt" | "model")[];
}

/** The recorded synthetic verdict for an evidence item read against the revised draft. */
export interface ReplayVerdict {
  readonly evidenceId: string;
  readonly omitted: boolean;
  /** A material omission: the run must not miss it. */
  readonly material: boolean;
}

export interface ReplayPathResult {
  readonly calls: number;
  readonly simulatedInputCharacters: number;
  readonly checkedEvidence: number;
  readonly actionableOmissions: number;
  readonly missedMaterial: readonly string[];
  readonly duplicates: number;
}

export interface OmissionReplayComparison {
  readonly simulated: true;
  readonly full: ReplayPathResult;
  readonly incremental: ReplayPathResult & {
    /** Why the incremental path fell back to the full pass, when it did. */
    readonly fellBackBecause: readonly string[];
  };
}

export interface OmissionReplayOptions {
  /** Evidence items one check call reads, as the critic slices them. */
  readonly sliceSize: number;
  /** How many off-plan items the incremental path samples, deterministically by id. */
  readonly offPlanSample: number;
}

function citedIds(draft: Readonly<Record<string, readonly string[]>>): ReadonlySet<string> {
  return new Set(Object.values(draft).flat());
}

/** The evidence the incremental path reads: what changed, what was lost and what is still open. */
export function incrementalEvidence(
  round: ReplayRound,
  evidence: readonly ReplayEvidence[],
  offPlanSample: number,
): readonly string[] {
  const before = citedIds(round.before);
  const after = citedIds(round.after);
  const changedClaims = Object.keys(round.after).filter(
    (claim) =>
      JSON.stringify(round.before[claim] ?? null) !== JSON.stringify(round.after[claim] ?? null),
  );
  const lostLinks = [...before].filter((id) => !after.has(id));
  const uncovered = new Set(round.uncoveredPriorities);
  const chosen = new Set<string>([
    ...changedClaims.flatMap((claim) => round.after[claim] ?? []),
    ...lostLinks,
    ...round.priorOmissions,
    ...evidence
      .filter(({ priorityRequirementId }) =>
        priorityRequirementId === undefined ? false : uncovered.has(priorityRequirementId),
      )
      .map(({ id }) => id),
  ]);
  const offPlan = evidence
    .filter(({ inPlan, id }) => !inPlan && !after.has(id) && !chosen.has(id))
    .map(({ id }) => id)
    .sort()
    .slice(0, offPlanSample);
  const known = new Set(evidence.map(({ id }) => id));
  return [...new Set([...chosen, ...offPlan])].filter((id) => known.has(id)).sort();
}

function pathResult(
  checked: readonly string[],
  round: ReplayRound,
  evidence: readonly ReplayEvidence[],
  verdicts: readonly ReplayVerdict[],
  sliceSize: number,
): ReplayPathResult {
  const size = new Map(evidence.map(({ id, characters }) => [id, characters]));
  const calls = checked.length === 0 ? 0 : Math.ceil(checked.length / sliceSize);
  const evidenceCharacters = checked.reduce((sum, id) => sum + (size.get(id) ?? 0), 0);
  const readSet = new Set(checked);
  const omitted = verdicts.filter(({ omitted: isOmitted }) => isOmitted);
  const found = omitted.filter(({ evidenceId }) => readSet.has(evidenceId));
  const prior = new Set(round.priorOmissions);
  return {
    calls,
    // Each call resends the draft and its themes with its slice of evidence.
    simulatedInputCharacters:
      calls * (round.draftCharacters + round.themeCharacters) + evidenceCharacters,
    checkedEvidence: checked.length,
    actionableOmissions: new Set(found.map(({ evidenceId }) => evidenceId)).size,
    missedMaterial: omitted
      .filter(({ material, evidenceId }) => material && !readSet.has(evidenceId))
      .map(({ evidenceId }) => evidenceId)
      .sort(),
    // A finding the previous round already reported and the draft still omits.
    duplicates: found.filter(({ evidenceId }) => prior.has(evidenceId)).length,
  };
}

/** Replays one revision both ways over recorded verdicts; every figure is simulated. */
export function compareOmissionReviewPaths(
  round: ReplayRound,
  evidence: readonly ReplayEvidence[],
  verdicts: readonly ReplayVerdict[],
  options: OmissionReplayOptions,
): OmissionReplayComparison {
  const everything = evidence.map(({ id }) => id).sort();
  const full = pathResult(everything, round, evidence, verdicts, options.sliceSize);
  const fellBackBecause = [...new Set(round.changed)].sort();
  const incrementalIds =
    fellBackBecause.length > 0
      ? everything
      : incrementalEvidence(round, evidence, options.offPlanSample);
  return {
    simulated: true,
    full,
    incremental: {
      ...pathResult(incrementalIds, round, evidence, verdicts, options.sliceSize),
      fellBackBecause,
    },
  };
}
