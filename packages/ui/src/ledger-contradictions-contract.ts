/**
 * What a check of the accomplishment list for contradictions answers (#3843): groups of entries
 * that describe the same work and disagree, each with one question for the candidate.
 */

export const ledgerContradictionKinds = ["part", "figure", "date", "extent"] as const;
export type LedgerContradictionKind = (typeof ledgerContradictionKinds)[number];

export interface LedgerContradictionView {
  readonly entryIds: readonly string[];
  readonly kinds: readonly LedgerContradictionKind[];
  readonly question: string;
}

export interface LedgerContradictionsResult {
  readonly workspaceId: string;
  readonly profileId: string;
  /** The ledger version that was checked. */
  readonly ledgerVersion: number;
  readonly checkedEntries: number;
  readonly contradictions: readonly LedgerContradictionView[];
}

type Raw = Readonly<Record<string, unknown>>;

const record = (value: unknown): Raw | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : undefined;

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

const count = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;

function normalizeGroup(value: unknown): LedgerContradictionView | undefined {
  const raw = record(value);
  if (raw === undefined || !Array.isArray(raw.entryIds) || !Array.isArray(raw.kinds)) {
    return undefined;
  }
  const entryIds = raw.entryIds.map(text);
  const kinds = raw.kinds.filter((kind): kind is LedgerContradictionKind =>
    (ledgerContradictionKinds as readonly unknown[]).includes(kind),
  );
  const question = text(raw.question);
  if (entryIds.length < 2 || entryIds.includes(undefined) || question === undefined) {
    return undefined;
  }
  return { entryIds: entryIds as string[], kinds, question };
}

export function normalizeLedgerContradictionsResult(
  value: unknown,
): LedgerContradictionsResult | undefined {
  const raw = record(value);
  if (raw === undefined || !Array.isArray(raw.contradictions)) return undefined;
  const workspaceId = text(raw.workspaceId);
  const profileId = text(raw.profileId);
  const ledgerVersion = count(raw.ledgerVersion);
  const checkedEntries = count(raw.checkedEntries);
  const contradictions = raw.contradictions.map(normalizeGroup);
  if (
    workspaceId === undefined ||
    profileId === undefined ||
    ledgerVersion === undefined ||
    checkedEntries === undefined ||
    contradictions.includes(undefined)
  ) {
    return undefined;
  }
  return {
    workspaceId,
    profileId,
    ledgerVersion,
    checkedEntries,
    contradictions: contradictions as LedgerContradictionView[],
  };
}
