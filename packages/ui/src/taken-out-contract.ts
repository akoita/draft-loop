import type { ApiSchemas } from "@draft-loop/client-core/api-client";

/**
 * What the simple path took out of a CV (#3620): the claims an earlier round found no document
 * for, which the revisions then dropped. The host reads the run's findings report; only the
 * finding's own words cross the bridge, never the draft or an evidence excerpt.
 */

export interface TakenOutClaim {
  /** The round whose review last raised it. */
  readonly round: number;
  /** The finding as the reviewer wrote it. */
  readonly message: string;
}

export interface TakenOutResult {
  readonly runId: string;
  readonly claims: readonly TakenOutClaim[];
}

/** The findings that say a claim has no document behind it. */
const takenOutCodes = new Set(["unsupported-claim", "unsupported-quantification"]);

/** Decisions that kept the claim: the person said it stands, so it was not taken out. */
const keptDecisions = new Set(["rejected", "overridden"]);

const maxClaims = 50;

type Report = Pick<ApiSchemas["FindingsReport"], "rounds" | "findings">;
type Finding = Report["findings"][number];

/**
 * The claims taken out, from a findings report. A claim counts when an earlier round found no
 * document for it, the person did not keep it, and the latest round no longer raises it.
 */
export function takenOutClaims({ rounds, findings }: Report): readonly TakenOutClaim[] {
  const latest = Math.max(...rounds.map(({ number }) => number));
  const keyOf = ({ code, claimId, message }: Finding) => `${code}:${claimId ?? message}`;
  const unsupported = findings.filter(({ code }) => takenOutCodes.has(code));
  const standing = new Set(
    unsupported
      .filter(({ round, decision }) => round === latest || keptDecisions.has(decision))
      .map(keyOf),
  );
  const taken = new Map<string, TakenOutClaim>();
  for (const finding of unsupported) {
    const key = keyOf(finding);
    if (!standing.has(key)) taken.set(key, { round: finding.round, message: finding.message });
  }
  return [...taken.values()].slice(0, maxClaims);
}
