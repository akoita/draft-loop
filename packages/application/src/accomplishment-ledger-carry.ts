import type { CanonicalCandidateProfileFact } from "@draft-loop/domain";
import {
  type AccomplishmentLedger,
  type AccomplishmentLedgerEntry,
  accomplishmentLedgerFields,
} from "@draft-loop/schemas/accomplishment-ledger";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";

/** What a list entry was built from: the parts of a fact that its fields repeat. */
function sameFact(
  left: CanonicalCandidateProfileFact,
  right: CanonicalCandidateProfileFact | undefined,
): boolean {
  return (
    right !== undefined &&
    left.category === right.category &&
    left.subjectId === right.subjectId &&
    left.field === right.field &&
    left.value === right.value
  );
}

/** Whether the entry names the fact, or describes the same role or project. */
function rests(entry: AccomplishmentLedgerEntry, fact: CanonicalCandidateProfileFact): boolean {
  return (
    entry.subjectId === fact.subjectId ||
    entry.roleFactIds.includes(fact.id) ||
    accomplishmentLedgerFields(entry).some(
      ({ field }) => field.basis === "inferred" && field.readsFrom.factIds.includes(fact.id),
    )
  );
}

/**
 * The accomplishment list for a profile version that only differs by changes the person accepted
 * (#4060), so a small accepted change does not make the whole list outdated and a review keeps
 * choosing from it. Undefined when an accepted change corrected or removed a fact that an entry
 * rests on: that list has to be built again.
 */
export function carriedAccomplishmentLedger(
  ledger: AccomplishmentLedger,
  before: CanonicalCandidateProfileVersionRecord,
  after: CanonicalCandidateProfileVersionRecord,
  createdAt: string,
): AccomplishmentLedger | undefined {
  if (
    ledger.profile.id !== before.profile.id ||
    ledger.profile.version !== before.profile.version ||
    ledger.profile.checksum !== before.checksum
  ) {
    return undefined;
  }
  const now = new Map<string, CanonicalCandidateProfileFact>(
    after.profile.facts.map((fact) => [fact.id, fact]),
  );
  const changed = before.profile.facts.filter((fact) => !sameFact(fact, now.get(fact.id)));
  if (changed.some((fact) => ledger.entries.some((entry) => rests(entry, fact)))) return undefined;
  return {
    ...ledger,
    version: ledger.version + 1,
    parentVersion: ledger.version,
    createdAt,
    profile: {
      id: after.profile.id,
      version: after.profile.version,
      checksum: after.checksum,
    },
  };
}
