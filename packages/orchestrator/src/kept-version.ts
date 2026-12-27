import type { ReadinessEvaluation } from "@draft-loop/evaluations";
import type { DraftArtifact } from "@draft-loop/schemas";

import type { CheckedVersion, RunSnapshot } from "./index.js";

/**
 * The checked version a review ended past (#4007): a later round's, set aside because an earlier
 * one left fewer blocking findings. It keeps its findings, so its round stays readable.
 */
export interface PassedOverVersion extends CheckedVersion {
  /** The round of the version kept instead. */
  readonly keptRound: number;
  /** The last round the run had started when it settled; the next revision comes after it. */
  readonly usedRound: number;
}

/** The findings that block approval. */
export function blockingFindingCount(findings: CheckedVersion["findings"]): number {
  return findings.filter(({ severity }) => severity === "error").length;
}

const lineOf = ({ claims, sections }: DraftArtifact, claimId: string | undefined) => {
  const blockId = claims.find(({ id }) => id === claimId)?.blockId;
  return sections.flatMap(({ blocks }) => blocks).find(({ id }) => id === blockId)?.text;
};

/**
 * The blocking findings that are new with this version. A wrong fact on a line the earlier version
 * holds word for word is wrong there too: its critic missed it, so going back would hide it.
 */
function blockersPast(before: CheckedVersion, current: CheckedVersion): number {
  const earlier = new Set(
    before.artifact.sections.flatMap(({ blocks }) => blocks.map(({ text }) => text)),
  );
  return blockingFindingCount(
    current.findings.filter(({ category, claimId }) => {
      const line = category === "factuality" ? lineOf(current.artifact, claimId) : undefined;
      return line === undefined || !earlier.has(line);
    }),
  );
}

type RoundSnapshot = Pick<RunSnapshot, "round" | "passedOver">;

/** The rounds the run has used: more than its current round once it kept an earlier version. */
export function roundsUsed(snapshot: RoundSnapshot): number {
  return Math.max(snapshot.round, snapshot.passedOver?.usedRound ?? 0);
}

/** The round whose version the current round revises: the kept one's, not always the one before. */
export function roundBefore(snapshot: RoundSnapshot): number {
  const passed = snapshot.passedOver;
  return passed != null && passed.usedRound === snapshot.round - 1
    ? passed.keptRound
    : snapshot.round - 1;
}

/** The snapshot as "the round before" lookups need it when its revision started further back. */
export function withRoundBefore<Snapshot extends RoundSnapshot>(snapshot: Snapshot): Snapshot {
  return { ...snapshot, round: roundBefore(snapshot) + 1 };
}

/** The last evaluation, read as the previous round's when its version is the one revised. */
export function evaluationBefore(
  snapshot: Pick<RunSnapshot, "round" | "passedOver" | "latestEvaluation">,
): ReadinessEvaluation | null {
  const evaluation = snapshot.latestEvaluation;
  return evaluation !== null && evaluation.round === roundBefore(snapshot)
    ? { ...evaluation, round: snapshot.round - 1 }
    : evaluation;
}

/** The artifact numbered above every version of the run, so two versions never share a number. */
export function numberedAfterPassedOver<Output>(
  output: Output,
  snapshot: Pick<RunSnapshot, "passedOver">,
): Output {
  const passed = snapshot.passedOver?.artifact.version;
  if (passed === undefined || typeof output !== "object" || output === null) return output;
  const { version } = output as Partial<DraftArtifact>;
  return typeof version === "number" && version <= passed
    ? { ...output, version: passed + 1 }
    : output;
}

/**
 * The best version checked before this critique, or null when this one is at least as good: fewest
 * blocking findings, the later version on a tie, without the wrong facts both hold. Only versions since the candidate's last revision
 * request compare, so a revision they asked for is never undone.
 */
export function earlierBestVersion(
  snapshot: Pick<RunSnapshot, "bestVersion" | "checkedVersion" | "comparesFromRound">,
  current: CheckedVersion | null,
): CheckedVersion | null {
  const before = snapshot.bestVersion ?? snapshot.checkedVersion ?? null;
  if (before === null || current === null) return null;
  if (before.round < (snapshot.comparesFromRound ?? 1) || before.round >= current.round)
    return null;
  return blockingFindingCount(before.findings) < blockersPast(before, current) ? before : null;
}

/**
 * The snapshot of a review that ends here, on its best checked version. `newest` is the last
 * version a critique finished on; it becomes the passed-over one when an earlier version is kept.
 */
export function settledOnBestVersion(
  snapshot: RunSnapshot,
  newest: CheckedVersion | null,
): RunSnapshot {
  const best = snapshot.bestVersion ?? null;
  if (best === null || newest === null) return snapshot;
  const usedRound = Math.max(
    roundsUsed(snapshot),
    ...snapshot.executionHistory
      .filter((execution) => execution.runId === snapshot.runId)
      .map((execution) => execution.round),
  );
  return {
    ...snapshot,
    round: best.round,
    artifact: best.artifact,
    findings: best.findings,
    latestEvaluation: best.latestEvaluation,
    scoreHistory: best.scoreHistory,
    checkedVersion: best,
    bestVersion: null,
    passedOver: { ...newest, keptRound: best.round, usedRound },
  };
}

/** What the run event says when a review ends on an earlier version; empty when it does not. */
export function keptVersionDetails(
  snapshot: RunSnapshot,
): Readonly<Record<string, string | number>> {
  const kept = keptVersion(snapshot);
  return kept === null
    ? {}
    : {
        keptVersion: kept.version,
        keptBlockingFindings: kept.blockingFindings,
        passedOverVersion: kept.passedOverVersion,
        passedOverBlockingFindings: kept.passedOverBlockingFindings,
      };
}

/** Which version the review kept over a later one, and the blocking findings that decided it. */
export interface KeptVersion {
  readonly version: number;
  readonly blockingFindings: number;
  readonly passedOverVersion: number;
  readonly passedOverBlockingFindings: number;
}

/** The choice as the screens tell it, or null while the run is not resting on a kept version. */
export function keptVersion(
  snapshot: Pick<RunSnapshot, "round" | "passedOver" | "checkedVersion">,
): KeptVersion | null {
  const passed = snapshot.passedOver;
  const kept = snapshot.checkedVersion;
  if (passed == null || kept == null) return null;
  if (snapshot.round !== passed.keptRound || kept.round !== passed.keptRound) return null;
  return {
    version: kept.artifact.version,
    blockingFindings: blockingFindingCount(kept.findings),
    passedOverVersion: passed.artifact.version,
    passedOverBlockingFindings: blockingFindingCount(passed.findings),
  };
}

/** The run as it stood on the passed-over version, for the history of its round; null without one. */
export function passedOverSnapshot(snapshot: RunSnapshot): RunSnapshot | null {
  const passed = snapshot.passedOver;
  if (passed == null) return null;
  return {
    ...snapshot,
    state: "awaiting-approval",
    round: passed.round,
    artifact: passed.artifact,
    findings: passed.findings,
    latestEvaluation: passed.latestEvaluation,
    scoreHistory: passed.scoreHistory,
  };
}
