import type { CanonicalCandidateProfileFact } from "@draft-loop/domain";
import {
  type AccomplishmentLedger,
  type AccomplishmentLedgerEntry,
  accomplishmentLedgerSchemaVersion,
  maximumAccomplishmentLedgerEntries,
  maximumAccomplishmentLedgerTextLength,
} from "@draft-loop/schemas/accomplishment-ledger";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";

import { movedAccomplishmentLedger, placingFacts } from "./accomplishment-ledger-move.js";
import { ledgerPlaces } from "./accomplishment-ledger-places.js";
import { unlistedFactCheck } from "./accomplishment-ledger-unlisted-facts.js";
import { ledgerEntryText } from "./ledger-requirement-match.js";

/*
 * The accomplishment list of a reviewed profile, built from its facts with no model call. The
 * profile's reading already states each accomplishment in one fact, with its passage and the job
 * or project it belongs to, so the list shows those facts and never asks a model for them again.
 * What an earlier list holds stays, with the candidate's corrections: only the facts it does not
 * carry are added. A project's features and descriptions stand in only where no fact says what
 * was done there.
 */

type Fact = CanonicalCandidateProfileFact;

/** Whether a fact still says the same of the same job or project. */
const sameFact = (left: Fact, right: Fact | undefined): boolean =>
  right !== undefined &&
  left.category === right.category &&
  left.subjectId === right.subjectId &&
  left.field === right.field &&
  left.value === right.value;

const entryPrefix = "fact-";
const entryIdOf = (factId: string) => `${entryPrefix}${factId}`;

/** Whether a fact, not a model, gave the entry. */
export const isFactEntry = (entry: Pick<AccomplishmentLedgerEntry, "id">): boolean =>
  entry.id.startsWith(entryPrefix);

/** Project facts that name or describe a setting rather than say what was done. */
const settingField =
  /\b(names?|titles?|stack|technolog\w*|repository|visibility|context|status)\b/iu;

const statesWork = (fact: Fact): boolean =>
  fact.category === "achievement" ||
  (fact.category === "project" && !settingField.test(fact.field));

/** Project facts that say what was done; the others describe what the project is. */
const deedField = /contribut|result|outcome|achiev|deliver|impact/iu;
const statesDeed = (fact: Fact): boolean =>
  fact.category === "achievement" || (statesWork(fact) && deedField.test(fact.field));

/** The most descriptions that stand in for a project no fact states a deed of. */
const maximumDescriptions = 3;

/** Numbers in a text, with thousands separators and decimal commas made uniform. */
const numbersIn = (text: string): readonly string[] =>
  (text.match(/\d+(?:[.,]\d+)*/gu) ?? []).map((value) =>
    value.replace(/[.,](?=\d{3}\b)/gu, "").replace(",", "."),
  );

const clip = (text: string) => text.trim().slice(0, maximumAccomplishmentLedgerTextLength);

function entryOf(fact: Fact, subjectId: string, facts: readonly Fact[]): AccomplishmentLedgerEntry {
  const readsFrom = { entryIds: [], factIds: [fact.id as string] };
  const value = clip(fact.value);
  const numbers = numbersIn(value);
  // A quote stands behind the words only when it holds each of their numbers.
  const quoted = fact.provenance.find(({ quote }) => {
    if (quote === undefined || quote.length > maximumAccomplishmentLedgerTextLength) return false;
    const held = new Set(numbersIn(quote));
    return numbers.every((number) => held.has(number));
  });
  const action = (): AccomplishmentLedgerEntry["action"] => {
    if (quoted?.quote === undefined) return { basis: "inferred", value, readsFrom };
    const { quote: excerpt, ...source } = quoted;
    return { basis: "quoted", value, excerpt, source };
  };
  return {
    id: entryIdOf(fact.id),
    subjectId,
    roleFactIds: [...new Set([...placingFacts(subjectId, facts), fact.id as string])],
    action: action(),
    part: { basis: "inferred", value: "contributed", readsFrom },
    scale: null,
    outcome: null,
    consequence: null,
    skills: [],
    strength: "activity-only",
  };
}

/** Whether the candidate marked the entry or put part of it in their own words. */
export function touchedByCandidate(entry: AccomplishmentLedgerEntry): boolean {
  if (entry.review !== undefined) return true;
  const fields = [entry.action, entry.part, entry.scale, entry.outcome, entry.consequence];
  return [...fields, ...entry.skills].some((field) => field?.basis === "stated");
}

/** The list without what it says of facts that were corrected or removed since. */
function withoutChangedFacts(
  ledger: AccomplishmentLedger,
  changed: readonly Fact[],
): AccomplishmentLedger {
  const work = changed.filter(statesWork);
  const removed = new Set(work.map(({ id }) => entryIdOf(id)));
  const changedIds = new Set<string>(work.map(({ id }) => id));
  const entries = ledger.entries.filter((entry) => {
    if (touchedByCandidate(entry)) return true;
    if (removed.has(entry.id)) return false;
    // Its words were read from the changed facts alone.
    if (entry.action.basis === "inferred") {
      const { entryIds, factIds } = entry.action.readsFrom;
      if (entryIds.length === 0 && factIds.every((id) => changedIds.has(id))) return false;
    }
    const { isUnlisted } = unlistedFactCheck([ledgerEntryText(entry)]);
    return !work.some(
      (fact) => fact.subjectId === entry.subjectId && !isUnlisted(fact) && !isFactEntry(entry),
    );
  });
  return { ...ledger, entries };
}

export interface LedgerFromFactsInput {
  /** The reviewed profile version the list is for. */
  readonly after: CanonicalCandidateProfileVersionRecord;
  /** The newest list the profile has, and the profile version it belongs to. */
  readonly earlier?: {
    readonly ledger: AccomplishmentLedger;
    readonly profile: CanonicalCandidateProfileVersionRecord;
  };
  readonly createdAt: string;
}

/**
 * The list of a reviewed profile version: what the earlier list holds and is still true, then one
 * entry for each fact that states work no entry of the same job or project carries. The earlier
 * list itself when it is of this version and nothing is missing; undefined when the profile
 * states no work.
 */
export function ledgerFromFacts(input: LedgerFromFactsInput): AccomplishmentLedger | undefined {
  const { after, earlier, createdAt } = input;
  const { profile } = after;
  const facts: readonly Fact[] = profile.facts;
  const sameVersion = earlier?.ledger.profile.version === profile.version;
  // A list that took the facts of this version already is complete, whatever was corrected since.
  if (earlier !== undefined && sameVersion && earlier.ledger.entries.some(isFactEntry)) {
    return earlier.ledger;
  }
  const before = new Map<string, Fact>(
    (earlier?.profile.profile.facts ?? []).map((fact) => [fact.id, fact]),
  );
  const now = new Map<string, Fact>(facts.map((fact) => [fact.id, fact]));
  const edited = facts.some(({ id }) => before.has(id));
  const kept =
    earlier === undefined || sameVersion
      ? earlier?.ledger
      : movedAccomplishmentLedger(
          edited
            ? withoutChangedFacts(
                earlier.ledger,
                [...before.values()].filter((fact) => !sameFact(fact, now.get(fact.id))),
              )
            : earlier.ledger,
          earlier.profile,
          after,
          createdAt,
        );

  const placeOf = ledgerPlaces(facts);
  const checks = new Map<string, ReturnType<typeof unlistedFactCheck>>();
  const checkOf = (subjectId: string) => {
    const { key } = placeOf(subjectId);
    const check = checks.get(key) ?? unlistedFactCheck([]);
    checks.set(key, check);
    return check;
  };
  const entries = kept?.entries ?? [];
  for (const entry of entries) checkOf(entry.subjectId).list(ledgerEntryText(entry));
  const taken = new Set(entries.map(({ id }) => id));
  // Once a list took its profile's facts, an edited profile only adds what changed.
  const tookFacts = edited && earlier?.ledger.entries.some(isFactEntry) === true;
  const added: AccomplishmentLedgerEntry[] = [];
  const take = (fact: Fact): boolean => {
    if (entries.length + added.length >= maximumAccomplishmentLedgerEntries) return false;
    if (fact.subjectId === undefined || taken.has(entryIdOf(fact.id))) return false;
    if (tookFacts && sameFact(fact, before.get(fact.id))) return false;
    const check = checkOf(fact.subjectId);
    if (!check.isUnlisted(fact)) return false;
    added.push(entryOf(fact, fact.subjectId, facts));
    check.list(fact.value);
    return true;
  };
  for (const fact of facts) if (statesDeed(fact)) take(fact);
  // What a project is says enough only where nothing says what was done there.
  const placeKey = (subjectId: string) => placeOf(subjectId).key;
  const told = new Set([...entries, ...added].map(({ subjectId }) => placeKey(subjectId)));
  const described = new Map<string, number>();
  for (const fact of facts) {
    if (fact.subjectId === undefined || !statesWork(fact) || statesDeed(fact)) continue;
    const key = placeKey(fact.subjectId);
    const count = described.get(key) ?? 0;
    if (!told.has(key) && count < maximumDescriptions && take(fact)) described.set(key, count + 1);
  }
  if (added.length === 0 && (kept === undefined || sameVersion)) return kept;
  const parent = earlier?.ledger;
  return {
    schemaVersion: accomplishmentLedgerSchemaVersion,
    id: parent?.id ?? `ledger-${profile.id}`,
    version: (parent?.version ?? 0) + 1,
    ...(parent === undefined ? {} : { parentVersion: parent.version }),
    createdAt,
    profile: { id: profile.id, version: profile.version, checksum: after.checksum },
    entries: [...entries, ...added],
    patterns: kept?.patterns ?? [],
  };
}
