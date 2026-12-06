import {
  type AccomplishmentLedger,
  type AccomplishmentLedgerCorrection,
  type AccomplishmentLedgerEntry,
  accomplishmentLedgerSchema,
} from "@draft-loop/schemas/accomplishment-ledger";

/**
 * The candidate's corrections to an accomplishment ledger (#3529), applied in order to one
 * version and returned as the next version of the same ledger and profile version. A corrected
 * field holds the candidate's own words with basis `stated`; marking an entry wrong or setting
 * its usage records a review on the entry. Nothing is removed: a wrong entry stays on record.
 */
export class AccomplishmentLedgerCorrectionError extends Error {
  readonly code: "unknown_entry" | "invalid_correction";

  constructor(code: AccomplishmentLedgerCorrectionError["code"], message: string) {
    super(message);
    this.name = "AccomplishmentLedgerCorrectionError";
    this.code = code;
  }
}

function reviewOf(entry: AccomplishmentLedgerEntry, at: string) {
  return entry.review === undefined
    ? { wrong: false, reviewedAt: at }
    : { ...entry.review, reviewedAt: at };
}

function corrected(
  entry: AccomplishmentLedgerEntry,
  correction: AccomplishmentLedgerCorrection,
  at: string,
): AccomplishmentLedgerEntry {
  switch (correction.kind) {
    case "correct":
      return {
        ...entry,
        [correction.field]: { basis: "stated", value: correction.value, statedAt: at },
        review: reviewOf(entry, at),
      };
    case "part":
      return {
        ...entry,
        part: { basis: "stated", value: correction.part, statedAt: at },
        review: reviewOf(entry, at),
      };
    case "wrong":
      return { ...entry, review: { ...reviewOf(entry, at), wrong: correction.wrong } };
    case "usage": {
      const { usage: _cleared, ...review } = reviewOf(entry, at);
      return {
        ...entry,
        review: correction.usage === null ? review : { ...review, usage: correction.usage },
      };
    }
  }
}

export function applyAccomplishmentLedgerCorrections(
  ledger: AccomplishmentLedger,
  corrections: readonly AccomplishmentLedgerCorrection[],
  at: string,
): AccomplishmentLedger {
  const entries = new Map(ledger.entries.map((entry) => [entry.id, entry]));
  for (const correction of corrections) {
    const entry = entries.get(correction.entryId);
    if (entry === undefined) {
      throw new AccomplishmentLedgerCorrectionError(
        "unknown_entry",
        `The ledger has no entry ${correction.entryId}.`,
      );
    }
    entries.set(entry.id, corrected(entry, correction, at));
  }
  const next = {
    ...ledger,
    version: ledger.version + 1,
    parentVersion: ledger.version,
    createdAt: at,
    entries: ledger.entries.map((entry) => entries.get(entry.id) ?? entry),
  };
  const parsed = accomplishmentLedgerSchema.safeParse(next);
  if (!parsed.success) {
    throw new AccomplishmentLedgerCorrectionError(
      "invalid_correction",
      "The corrected ledger is invalid.",
    );
  }
  return parsed.data;
}

/** True when the candidate lets the entry be used: not marked wrong and not never-say. */
export function accomplishmentLedgerEntryUsable(entry: AccomplishmentLedgerEntry): boolean {
  return entry.review?.wrong !== true && entry.review?.usage !== "never-say";
}
