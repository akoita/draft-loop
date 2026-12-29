import type { CanonicalCandidateProfileFact } from "@draft-loop/domain";
import type { CanonicalCandidateProfileProvenanceReference } from "@draft-loop/schemas";
import type {
  AccomplishmentLedger,
  AccomplishmentLedgerEntry,
  AccomplishmentLedgerTextField,
} from "@draft-loop/schemas/accomplishment-ledger";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";

import { statedWords } from "./stated-passages.js";

/*
 * Moves an accomplishment list to a profile read again from the same documents (#4062). The new
 * reading names its facts, roles and projects anew, but both readings quote the same passages, so
 * a role or project is found again by the passages its facts share. An entry keeps its words, its
 * quotes and the candidate's corrections. One whose role, source or basis is gone is left out.
 */

type Fact = CanonicalCandidateProfileFact;
type Source = Omit<CanonicalCandidateProfileProvenanceReference, "kind" | "quote">;

/** Shorter shared text says nothing about where a fact comes from. */
const minimumSharedCharacters = 16;
/** Most facts that place an entry: role, employer, dates, project name. */
const maximumPlacingFacts = 6;
const placingCategories: ReadonlySet<string> = new Set(["role", "employer", "date"]);

const sourceKey = (source: Source) =>
  JSON.stringify([source.storeId, source.knowledgeBaseId, source.sourceId, source.versionId]);
const plain = (text: string) => statedWords(text).join(" ");

interface ReadFact {
  readonly fact: Fact;
  readonly value: string;
  readonly quotes: readonly { readonly source: string; readonly text: string }[];
}

const readFacts = (facts: readonly Fact[]): readonly ReadFact[] =>
  facts.map((fact) => ({
    fact,
    value: plain(fact.value),
    quotes: fact.provenance.flatMap((reference) => {
      const text = plain(reference.quote ?? "");
      return text.length < minimumSharedCharacters ? [] : [{ source: sourceKey(reference), text }];
    }),
  }));

/** Whether two readings state the same thing or read it from the same passage. */
const sharesPassage = (left: ReadFact, right: ReadFact): boolean =>
  (left.fact.category === right.fact.category && left.value === right.value) ||
  left.quotes.some((one) =>
    right.quotes.some(
      (other) =>
        one.source === other.source &&
        (one.text.includes(other.text) || other.text.includes(one.text)),
    ),
  );

/** How many of the words two values share. */
function sharedWords(left: ReadFact, right: ReadFact): number {
  const words = new Set(right.value.split(" "));
  return left.value.split(" ").filter((word) => words.has(word)).length;
}

const employerOf = (facts: readonly Fact[], subjectId: string) => {
  const employer = facts.find(
    (fact) => fact.subjectId === subjectId && fact.category === "employer",
  );
  return employer === undefined ? undefined : plain(employer.value);
};

/** A subject of only certifications, languages or the like holds no accomplishments. */
const workSubjectCategories: ReadonlySet<string> = new Set([
  "role",
  "employer",
  "project",
  "achievement",
]);
const subjectsWithWork = (facts: readonly Fact[]): readonly string[] =>
  facts.flatMap(({ subjectId, category }) =>
    subjectId !== undefined && workSubjectCategories.has(category) ? [subjectId] : [],
  );

/** Each role or project of the old reading with the one of the new reading it became. */
function movedSubjects(
  old: readonly ReadFact[],
  matches: ReadonlyMap<string, readonly ReadFact[]>,
  now: readonly Fact[],
): ReadonlyMap<string, string> {
  const places = new Set(subjectsWithWork(now));
  const before = old.map(({ fact }) => fact);
  const votes = new Map<string, Map<string, number>>();
  for (const { fact } of old) {
    if (fact.subjectId === undefined) continue;
    const seen = new Set((matches.get(fact.id) ?? []).map((match) => match.fact.subjectId));
    const counted = votes.get(fact.subjectId) ?? new Map<string, number>();
    for (const subjectId of seen) {
      if (subjectId !== undefined && places.has(subjectId)) {
        counted.set(subjectId, (counted.get(subjectId) ?? 0) + 1);
      }
    }
    votes.set(fact.subjectId, counted);
  }
  return new Map(
    [...votes].flatMap(([subjectId, counted]) => {
      // An edited profile, and most new readings, still name the subject the same.
      if (places.has(subjectId)) return [[subjectId, subjectId] as const];
      const employer = employerOf(before, subjectId);
      // The new reading may split one job: the part that names the same employer comes first.
      const weight = ([candidate, count]: readonly [string, number]) =>
        employer !== undefined && employerOf(now, candidate) === employer ? count * 2 : count;
      const [best] = [...counted].sort((left, right) => weight(right) - weight(left));
      return best === undefined ? [] : [[subjectId, best[0]] as const];
    }),
  );
}

/** The facts that place an entry in the new reading: its role, employer and dates, or a name. */
export function placingFacts(subjectId: string, facts: readonly Fact[]): readonly string[] {
  const own = facts.filter((fact) => fact.subjectId === subjectId);
  const placing = own.filter(({ category }) => placingCategories.has(category));
  const project = own.filter(({ category }) => category === "project");
  const named = project.find(({ field }) => /name|title/iu.test(field)) ?? project[0] ?? own[0];
  return (placing.length > 0 ? placing : named === undefined ? [] : [named])
    .slice(0, maximumPlacingFacts)
    .map(({ id }) => id);
}

/**
 * The list on another version of the profile, or undefined when none of its entries finds its
 * place there.
 */
export function movedAccomplishmentLedger(
  ledger: AccomplishmentLedger,
  before: CanonicalCandidateProfileVersionRecord,
  after: CanonicalCandidateProfileVersionRecord,
  createdAt: string,
): AccomplishmentLedger | undefined {
  if (
    ledger.profile.id !== before.profile.id ||
    ledger.profile.id !== after.profile.id ||
    ledger.profile.version !== before.profile.version ||
    ledger.profile.checksum !== before.checksum ||
    after.profile.version <= before.profile.version
  ) {
    return undefined;
  }
  const old = readFacts(before.profile.facts);
  const now = readFacts(after.profile.facts);
  const matches = new Map(
    old.map((fact) => [
      fact.fact.id as string,
      now
        .filter((other) => sharesPassage(fact, other))
        .sort((left, right) => sharedWords(fact, right) - sharedWords(fact, left)),
    ]),
  );
  const subjects = movedSubjects(old, matches, after.profile.facts);
  const cited = (facts: readonly ReadFact[]) =>
    new Set(facts.flatMap(({ quotes }) => quotes.map(({ source }) => source)));
  const sources = cited(now);
  // An edited profile keeps its facts' ids: a source it never cited did not leave it.
  const ids = new Set(before.profile.facts.map(({ id }) => id));
  const edited = after.profile.facts.some(({ id }) => ids.has(id));
  const citedBefore = cited(old);
  const stands = (source: string) => sources.has(source) || (edited && !citedBefore.has(source));
  const factIds = (ids: readonly string[]) => [
    ...new Set(
      ids.flatMap((id) => {
        const match = matches.get(id)?.[0];
        return match === undefined ? [] : [match.fact.id as string];
      }),
    ),
  ];

  const move = (
    entry: AccomplishmentLedgerEntry,
    known: ReadonlySet<string>,
  ): AccomplishmentLedgerEntry | undefined => {
    const subjectId = subjects.get(entry.subjectId);
    if (subjectId === undefined) return undefined;
    const roleFactIds = [...placingFacts(subjectId, after.profile.facts)];
    const based = <Field extends AccomplishmentLedgerTextField | AccomplishmentLedgerEntry["part"]>(
      field: Field,
    ): Field | null => {
      if (field.basis === "stated") return field;
      if (field.basis === "quoted") return stands(sourceKey(field.source)) ? field : null;
      const readsFrom = {
        entryIds: field.readsFrom.entryIds.filter((id) => known.has(id)),
        factIds: factIds(field.readsFrom.factIds),
      };
      return readsFrom.entryIds.length + readsFrom.factIds.length === 0
        ? null
        : { ...field, readsFrom };
    };
    const optional = (field: AccomplishmentLedgerTextField | null) =>
      field === null ? null : based(field);
    const action = based(entry.action);
    if (action === null || roleFactIds.length === 0) return undefined;
    return {
      ...entry,
      subjectId,
      roleFactIds,
      action,
      part: based(entry.part) ?? {
        basis: "inferred",
        value: entry.part.value,
        readsFrom: { entryIds: [], factIds: roleFactIds },
      },
      scale: optional(entry.scale),
      outcome: optional(entry.outcome),
      consequence: optional(entry.consequence),
      skills: entry.skills.flatMap((skill) => based(skill) ?? []),
    };
  };

  // An entry that leaves can take the basis of one that reads from it: repeat until none does.
  let known = new Set(ledger.entries.map(({ id }) => id));
  let entries: readonly AccomplishmentLedgerEntry[] = [];
  for (;;) {
    entries = ledger.entries.flatMap((entry) =>
      known.has(entry.id) ? (move(entry, known) ?? []) : [],
    );
    if (entries.length === known.size) break;
    known = new Set(entries.map(({ id }) => id));
  }
  if (entries.length === 0) return undefined;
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
    entries: [...entries],
    patterns: ledger.patterns.flatMap((pattern) => {
      const entryIds = pattern.entryIds.filter((id) => known.has(id));
      return entryIds.length < 2 ? [] : [{ ...pattern, entryIds }];
    }),
  };
}
