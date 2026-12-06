import type { CanonicalCandidateProfile } from "@draft-loop/domain";
import { type FactUsageSettings, resolveFactUsage } from "@draft-loop/domain/fact-usage";
import {
  type AccomplishmentLedger,
  type AccomplishmentLedgerEntry,
  accomplishmentLedgerFields,
} from "@draft-loop/schemas/accomplishment-ledger";

import { accomplishmentLedgerEntryUsable } from "./accomplishment-ledger-corrections.js";

/**
 * The accomplishment ledger as an agent reads it (#3508): without any entry that touches a fact
 * the candidate marked never-say. An entry is left out when its role facts or an inference name
 * such a fact, when a field holds such a fact's value, or when an inference reads from an entry
 * already left out. Entries the candidate marked wrong or never-say are left out too (#3529). Patterns keep only the remaining entries, and need two of them.
 */
export interface AgentLedgerView {
  readonly ledger: AccomplishmentLedger;
  /** Entries left out because they touch a never-say fact or the candidate set them aside. */
  readonly withheld: number;
}

/** Values this short match too much text to stand for one fact. */
const minimumMatchedValueLength = 4;

export function agentLedgerView(
  ledger: AccomplishmentLedger,
  profile: Pick<CanonicalCandidateProfile, "facts">,
  usage: FactUsageSettings,
): AgentLedgerView {
  const neverSay = profile.facts.filter((fact) => resolveFactUsage(usage, fact) === "never-say");
  const neverSayIds = new Set(neverSay.map((fact) => fact.id));
  const neverSayValues = neverSay
    .map((fact) => fact.value.trim().toLocaleLowerCase())
    .filter((value) => value.length >= minimumMatchedValueLength);

  const touchesFact = (entry: AccomplishmentLedgerEntry) =>
    entry.roleFactIds.some((id) => neverSayIds.has(id)) ||
    accomplishmentLedgerFields(entry).some(({ field }) => {
      const text =
        `${field.value}\n${field.basis === "quoted" ? field.excerpt : ""}`.toLocaleLowerCase();
      if (neverSayValues.some((value) => text.includes(value))) return true;
      return (
        field.basis === "inferred" && field.readsFrom.factIds.some((id) => neverSayIds.has(id))
      );
    });

  const dropped = new Set(
    ledger.entries
      .filter((entry) => !accomplishmentLedgerEntryUsable(entry) || touchesFact(entry))
      .map((entry) => entry.id),
  );
  // An inference over a left-out entry would retell it: leave that entry out too, until none is.
  for (let changed = true; changed; ) {
    changed = false;
    for (const entry of ledger.entries) {
      if (dropped.has(entry.id)) continue;
      const readsDropped = accomplishmentLedgerFields(entry).some(
        ({ field }) =>
          field.basis === "inferred" && field.readsFrom.entryIds.some((id) => dropped.has(id)),
      );
      if (readsDropped) {
        dropped.add(entry.id);
        changed = true;
      }
    }
  }

  const entries = ledger.entries.filter((entry) => !dropped.has(entry.id));
  const patterns = ledger.patterns
    .map((pattern) => ({
      ...pattern,
      entryIds: pattern.entryIds.filter((id) => !dropped.has(id)),
    }))
    .filter((pattern) => pattern.entryIds.length >= 2);
  return { ledger: { ...ledger, entries, patterns }, withheld: dropped.size };
}
