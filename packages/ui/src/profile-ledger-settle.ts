import type {
  LedgerCorrectionInput,
  LedgerEntryView,
  LedgerPart,
} from "./accomplishment-ledger-contract.js";
import type { LedgerPartConflict } from "./profile-ledger-conflicts.js";

/**
 * What the points-to-settle box suggests for a question (#3847), so the person accepts an answer
 * instead of working one out, and what it remembers when they say two entries are different work.
 * No model call: the suggestion comes from where each entry's part comes from.
 */

/** Why a part is suggested: the person's own words, the evidence's own words, or caution. */
export type LedgerPartProposalReason = "stated" | "quoted" | "cautious";

export interface LedgerPartProposal {
  readonly part: LedgerPart;
  readonly reason: LedgerPartProposalReason;
}

/** From the smallest claim to the largest: a suggestion never claims more than an entry does. */
const cautiousOrder: readonly LedgerPart[] = ["contributed", "led", "owned"];

function onlyPart(entries: readonly LedgerEntryView[]): LedgerPart | undefined {
  const parts = new Set(entries.map(({ part }) => part.value));
  return parts.size === 1 ? entries[0]?.part.value : undefined;
}

/**
 * The part suggested for every entry of a question: the one the person already stated on an
 * entry, else the one the evidence gives in its own words, else the smallest claim among them.
 */
export function ledgerPartProposal(conflict: LedgerPartConflict): LedgerPartProposal {
  const stated = onlyPart(conflict.entries.filter(({ part }) => part.stated === true));
  if (stated !== undefined) return { part: stated, reason: "stated" };
  const quoted = onlyPart(conflict.entries.filter(({ part }) => part.quote !== undefined));
  if (quoted !== undefined) return { part: quoted, reason: "quoted" };
  const present = new Set(conflict.entries.map(({ part }) => part.value));
  const part = cautiousOrder.find((candidate) => present.has(candidate)) ?? "contributed";
  return { part, reason: "cautious" };
}

/** One part for every entry of a question, saved as the person's own words. */
export function ledgerSamePartAnswers(
  conflict: LedgerPartConflict,
  part: LedgerPart,
): LedgerCorrectionInput[] {
  return conflict.entries.map((entry) => ({ kind: "part", entryId: entry.id, part }));
}

/** The most corrections one save takes. */
export const ledgerSettleBatch = 50;

/**
 * The suggestions of as many questions as one save takes, in order, and how many questions
 * that settles.
 */
export function ledgerProposalBatch(conflicts: readonly LedgerPartConflict[]): {
  readonly corrections: LedgerCorrectionInput[];
  readonly settled: number;
} {
  const corrections: LedgerCorrectionInput[] = [];
  let settled = 0;
  for (const conflict of conflicts) {
    if (corrections.length + conflict.entries.length > ledgerSettleBatch) break;
    corrections.push(...ledgerSamePartAnswers(conflict, ledgerPartProposal(conflict).part));
    settled += 1;
  }
  return { corrections, settled };
}

/** What names a question: its entries, whatever their order. */
export function ledgerConflictKey(conflict: LedgerPartConflict): string {
  return conflict.entries
    .map(({ id }) => id)
    .sort()
    .join(" ");
}

export const ledgerDifferentWorkKey = "draft-loop.ledger.different-work";
const maximumRemembered = 500;

/**
 * The questions the person set aside as different work, remembered per device: saying two entries
 * are different work states nothing about their part, so it changes nothing in the list.
 */
export function readLedgerDifferentWork(
  storage: Pick<Storage, "getItem"> | undefined,
): ReadonlySet<string> {
  if (storage === undefined) return new Set();
  try {
    const raw: unknown = JSON.parse(storage.getItem(ledgerDifferentWorkKey) ?? "[]");
    return new Set(
      Array.isArray(raw) ? raw.filter((key): key is string => typeof key === "string") : [],
    );
  } catch {
    return new Set();
  }
}

/** Remembers one more question, ignoring a blocked or full store. */
export function writeLedgerDifferentWork(
  storage: Pick<Storage, "setItem"> | undefined,
  keys: ReadonlySet<string>,
): void {
  if (storage === undefined) return;
  try {
    storage.setItem(ledgerDifferentWorkKey, JSON.stringify([...keys].slice(-maximumRemembered)));
  } catch {
    // A blocked or full store costs the person the remembered answer, not the list.
  }
}
