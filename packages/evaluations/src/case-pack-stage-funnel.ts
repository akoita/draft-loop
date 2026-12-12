/*
 * Where a supported accomplishment disappears in a CV run (#3778). Requirement totals can hold
 * steady while distinct accomplishments drop out, so this follows each expected accomplishment of
 * a frozen synthetic case through the run's saved stage outputs and names the first stage that
 * lost it. It reads ids only, never source or draft text, and makes no model call. The case
 * pack's parity score (`scoreCasePackDraft`) is unchanged; this is a second, stage-by-stage view.
 */

export const funnelStages = [
  "extracted",
  "retrieved",
  "graded",
  "selected",
  "written",
  "retained",
  "exported",
] as const;
export type FunnelStage = (typeof funnelStages)[number];

/** One accomplishment a strong CV for the case states. */
export interface FunnelExpectation {
  readonly id: string;
  /** The role the accomplishment belongs to; a claim under another role earns no credit. */
  readonly roleId: string;
  /** Ids that state the same accomplishment; any one counts once, never twice. */
  readonly substitutes?: readonly string[];
  /** The candidate excluded it: it stays out of the denominator. */
  readonly excluded?: boolean;
  /** The candidate pinned it: reported apart so a lost pin is visible. */
  readonly pinned?: boolean;
}

/** One mention of an accomplishment by a stage, by id; `roleId` only where the stage writes. */
export interface FunnelMention {
  readonly id: string;
  readonly roleId?: string;
}

/**
 * The saved output of each stage as the ids it carried. A stage that was not saved is absent and
 * reads as unknown, never as zero.
 */
export type FunnelStageOutputs = Partial<Record<FunnelStage, readonly (string | FunnelMention)[]>>;

export type FunnelStageCount =
  | { readonly stage: FunnelStage; readonly status: "known"; readonly count: number }
  | { readonly stage: FunnelStage; readonly status: "unknown" };

export interface CasePackFunnel {
  /** Expected accomplishments, excluded ones left out. */
  readonly expected: number;
  readonly stages: readonly FunnelStageCount[];
  /** The first known stage that lost each accomplishment it had carried before; ids only. */
  readonly firstLoss: readonly { readonly id: string; readonly stage: FunnelStage }[];
  /** Expected accomplishments no known stage ever carried. */
  readonly neverCarried: readonly string[];
  /** Pinned accomplishments missing from the last known stage. */
  readonly lostPins: readonly string[];
}

/** Stages whose mentions carry a role: a wrong-role claim there does not count. */
const writingStages: ReadonlySet<FunnelStage> = new Set(["written", "retained", "exported"]);

function carriedBy(
  expectation: FunnelExpectation,
  mentions: readonly (string | FunnelMention)[],
  stage: FunnelStage,
): boolean {
  const ids = new Set([expectation.id, ...(expectation.substitutes ?? [])]);
  return mentions.some((mention) => {
    const { id, roleId } =
      typeof mention === "string" ? { id: mention, roleId: undefined } : mention;
    if (!ids.has(id)) return false;
    // A writing stage must place the claim under the accomplishment's own role.
    return !writingStages.has(stage) || roleId === expectation.roleId;
  });
}

/** Follows each expected accomplishment through the saved stages; counts and ids only. */
export function casePackFunnel(input: {
  readonly expectations: readonly FunnelExpectation[];
  readonly stages: FunnelStageOutputs;
}): CasePackFunnel {
  const expected = input.expectations.filter(({ excluded }) => excluded !== true);
  const known = funnelStages.filter((stage) => input.stages[stage] !== undefined);
  const carried = new Map(
    known.map((stage) => [
      stage,
      new Set(
        expected
          .filter((expectation) => carriedBy(expectation, input.stages[stage] ?? [], stage))
          .map(({ id }) => id),
      ),
    ]),
  );
  const firstLoss: { id: string; stage: FunnelStage }[] = [];
  const neverCarried: string[] = [];
  for (const { id } of expected) {
    let seen = false;
    let lost: FunnelStage | undefined;
    for (const stage of known) {
      const has = carried.get(stage)?.has(id) === true;
      if (has) seen = true;
      else if (seen && lost === undefined) lost = stage;
    }
    if (!seen && known.length > 0) neverCarried.push(id);
    else if (lost !== undefined) firstLoss.push({ id, stage: lost });
  }
  // An accomplishment no stage carried is lost at the first known stage, extraction included.
  for (const id of neverCarried) {
    const first = known[0];
    if (first !== undefined) firstLoss.push({ id, stage: first });
  }
  const last = known.at(-1);
  return {
    expected: expected.length,
    stages: funnelStages.map((stage) => {
      const set = carried.get(stage);
      return set === undefined
        ? { stage, status: "unknown" as const }
        : { stage, status: "known" as const, count: set.size };
    }),
    firstLoss: firstLoss.sort((left, right) => left.id.localeCompare(right.id)),
    neverCarried,
    lostPins:
      last === undefined
        ? []
        : expected
            .filter(({ pinned, id }) => pinned === true && carried.get(last)?.has(id) !== true)
            .map(({ id }) => id),
  };
}
