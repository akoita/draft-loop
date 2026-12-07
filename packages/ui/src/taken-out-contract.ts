/**
 * What the simple path took out of a CV (#3620): the claims an earlier round found no document
 * for, which the revisions then dropped. The host reads the run's findings report; only the
 * finding's own words cross the bridge, never the draft or an evidence excerpt.
 */

export interface TakenOutInput {
  readonly workspaceId: string;
  readonly runId: string;
}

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
export const takenOutCodes = ["unsupported-claim", "unsupported-quantification"] as const;

/** Decisions that kept the claim: the person said it stands, so it was not taken out. */
const keptDecisions = new Set(["rejected", "overridden"]);

type Raw = Readonly<Record<string, unknown>>;

const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const maxClaims = 50;
const maxMessageLength = 2_000;

function record(value: unknown): Raw | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Raw)
    : undefined;
}

function identifier(value: unknown): string | undefined {
  return typeof value === "string" && identifierPattern.test(value) ? value : undefined;
}

function roundNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function message(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" && value.length <= maxMessageLength
    ? value
    : undefined;
}

export function validateTakenOutInput(value: unknown): TakenOutInput | undefined {
  const raw = record(value);
  if (raw === undefined || Object.keys(raw).some((key) => key !== "workspaceId" && key !== "runId"))
    return undefined;
  const workspaceId = identifier(raw.workspaceId);
  const runId = identifier(raw.runId);
  return workspaceId === undefined || runId === undefined ? undefined : { workspaceId, runId };
}

export function normalizeTakenOutResult(value: unknown): TakenOutResult | undefined {
  const raw = record(value);
  const runId = identifier(raw?.runId);
  if (raw === undefined || runId === undefined || !Array.isArray(raw.claims)) return undefined;
  if (raw.claims.length > maxClaims) return undefined;
  const claims: TakenOutClaim[] = [];
  for (const item of raw.claims) {
    const claim = record(item);
    const round = roundNumber(claim?.round);
    const text = message(claim?.message);
    if (round === undefined || text === undefined) return undefined;
    claims.push({ round, message: text });
  }
  return { runId, claims };
}

/**
 * Reads the claims taken out from a findings report (version 1, JSON). A claim counts when an
 * earlier round found no document for it, the person did not keep it, and the latest round no
 * longer raises it. A report it cannot read gives an empty list, never an error.
 */
export function takenOutClaims(report: unknown): readonly TakenOutClaim[] {
  const raw = record(report);
  if (raw === undefined || !Array.isArray(raw.rounds) || !Array.isArray(raw.findings)) return [];
  const latest = Math.max(
    -1,
    ...raw.rounds.map((round) => roundNumber(record(round)?.number) ?? -1),
  );
  if (latest < 0) return [];
  const keyOf = (finding: Raw): string =>
    `${String(finding.code)}:${typeof finding.claimId === "string" ? finding.claimId : String(finding.message)}`;
  const findings = raw.findings
    .map(record)
    .filter(
      (finding): finding is Raw =>
        finding !== undefined &&
        (takenOutCodes as readonly unknown[]).includes(finding.code) &&
        roundNumber(finding.round) !== undefined &&
        message(finding.message) !== undefined,
    );
  const stillRaised = new Set(
    findings.filter((finding) => finding.round === latest).map((finding) => keyOf(finding)),
  );
  const kept = new Set(
    findings
      .filter((finding) => keptDecisions.has(String(finding.decision)))
      .map((finding) => keyOf(finding)),
  );
  const taken = new Map<string, TakenOutClaim>();
  for (const finding of findings) {
    const key = keyOf(finding);
    if (finding.round === latest || stillRaised.has(key) || kept.has(key)) continue;
    taken.set(key, { round: finding.round as number, message: finding.message as string });
  }
  return [...taken.values()].slice(0, maxClaims);
}
