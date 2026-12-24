/*
 * Builds an accomplishment ledger draft from one reviewed profile version (#3504). The model
 * sees numbered subjects, facts and sources and answers with numbers; the application turns
 * them into ids, checks every quote against its pinned source and every number against its
 * quote, and keeps a failed field only as an honest inference or drops it. The result always
 * passes `checkAccomplishmentLedger`.
 */
import type {
  CanonicalCandidateProfileProvenanceReference,
  CanonicalCandidateProfileFact as ProfileFactRecord,
} from "@draft-loop/schemas";
import {
  type AccomplishmentLedger,
  type AccomplishmentLedgerEntry,
  type AccomplishmentLedgerTextField,
  type AccomplishmentPart,
  accomplishmentLedgerSchema,
  accomplishmentLedgerSchemaVersion,
  accomplishmentParts,
  maximumAccomplishmentLedgerEntries,
  maximumAccomplishmentLedgerPatterns,
  maximumAccomplishmentLedgerReferences,
  maximumAccomplishmentLedgerSkills,
  maximumAccomplishmentLedgerTextLength,
} from "@draft-loop/schemas/accomplishment-ledger";
import {
  type AccomplishmentLedgerNoEntriesReason,
  type AccomplishmentLedgerProposal,
  accomplishmentLedgerAnswerSchema,
} from "@draft-loop/schemas/accomplishment-ledger-extraction";
import { checkAccomplishmentLedger, ledgerNumbers } from "./accomplishment-ledger-check.js";
import { repeatsListedEntry } from "./accomplishment-ledger-repeats.js";
import { proposalPositionsWithinRoom } from "./accomplishment-ledger-room.js";
import { isUnlistedFact } from "./accomplishment-ledger-unlisted-facts.js";

/** One pinned source the ledger may quote: its exact version and its full text. */
/** A profile fact as stored or as the domain reads it: either may come in. */
type CanonicalCandidateProfileFact = Readonly<Omit<ProfileFactRecord, "provenance">> & {
  readonly provenance: readonly Readonly<ProfileFactRecord["provenance"][number]>[];
};

export interface AccomplishmentLedgerSource {
  readonly reference: CanonicalCandidateProfileProvenanceReference;
  readonly text: string;
}

/** What the model is sent: numbered subjects, facts and sources, never ids. */
export interface AccomplishmentLedgerExtractionRequest {
  readonly operationId: string;
  readonly subjects: readonly { readonly number: number; readonly label: string }[];
  readonly facts: readonly {
    readonly number: number;
    readonly subjectNumber: number;
    readonly category: string;
    readonly field: string;
    readonly value: string;
  }[];
  readonly sources: readonly { readonly number: number; readonly text: string }[];
  /** The one subject whose accomplishments this call lists. */
  readonly subjectNumber: number;
  /**
   * On a follow-up call, what the subject's earlier calls already listed, one line each. The
   * call then lists only what they missed (#3710).
   */
  readonly alreadyListed?: readonly string[];
  /** On a follow-up call, the subject's facts whose statements no listed entry carries (#4023). */
  readonly unlistedFactNumbers?: readonly number[];
  readonly signal?: AbortSignal;
}

export interface AccomplishmentLedgerExtractionPort {
  readonly extract: (request: AccomplishmentLedgerExtractionRequest) => Promise<unknown>;
}

export interface DeriveAccomplishmentLedgerCommand {
  readonly operationId: string;
  readonly ledgerId: string;
  readonly version: number;
  readonly createdAt: string;
  readonly profile: {
    readonly id: string;
    readonly version: number;
    readonly checksum: string;
    readonly facts: readonly CanonicalCandidateProfileFact[];
  };
  readonly sources: readonly AccomplishmentLedgerSource[];
  /** Whether a quote occurs in its source outside withheld text; plain search by default. */
  readonly quoteFound?: (
    source: CanonicalCandidateProfileProvenanceReference,
    quote: string,
  ) => boolean;
  readonly signal?: AbortSignal;
  /**
   * A ledger of this profile version to extend. Its entries stay as they are, with their ids;
   * each subject that holds enough of them is asked once more for what they miss, and the result
   * is a version that corrects it (#3710).
   */
  readonly extend?: AccomplishmentLedger;
  /**
   * Told the build's size before its first call, so a caller can price it and stop it through
   * `signal` before anything is spent (#3626).
   */
  readonly onPlan?: (plan: AccomplishmentLedgerBuildPlan) => void;
}

/** A build's size before its first call: counts only, never content. */
export interface AccomplishmentLedgerBuildPlan {
  /** One model call per subject that can hold accomplishments; follow-up calls come on top. */
  readonly calls: number;
  /** Characters of the input every call repeats: subjects, facts and sources. */
  readonly repeatedInputCharacters: number;
}

/** What the application changed in the model's proposal, as counts. */
export interface AccomplishmentLedgerDerivationNotes {
  readonly proposedEntries: number;
  /** Subjects whose first call listed no entry. */
  readonly emptySubjects: number;
  /**
   * Each empty first call, by subject number, with the reason the model gave (#3734); "unstated"
   * for an answer without one.
   */
  readonly emptySubjectReasons: readonly Readonly<{
    readonly subjectNumber: number;
    readonly reason: AccomplishmentLedgerNoEntriesReason | "unstated";
  }>[];
  readonly droppedEntries: number;
  /** Follow-up entries left out because an entry of the subject already says it. */
  readonly repeatedEntries: number;
  /** Quoted fields whose quote or number did not hold and became inferences. */
  readonly quotesInferred: number;
  /** Optional fields dropped because their quote or number did not hold. */
  readonly fieldsDropped: number;
  readonly droppedPatterns: number;
}

export interface AccomplishmentLedgerDerivation {
  readonly ledger: AccomplishmentLedger;
  readonly notes: AccomplishmentLedgerDerivationNotes;
}

type ProposalField = AccomplishmentLedgerProposal["entries"][number]["fields"][number];
type ProposedField = Omit<ProposalField, "name" | "basis"> & {
  readonly basis: ProposalField["basis"] | "none";
};

const isPart = (value: string): value is AccomplishmentPart =>
  (accomplishmentParts as readonly string[]).includes(value.trim());

const noField: ProposedField = {
  basis: "none",
  value: "",
  excerpt: "",
  sourceNumber: 0,
  entryNumbers: [],
  factNumbers: [],
};

/** An entry's listed fields by name: the first of each, every skill, `none` when absent. */
function entryFields(entry: AccomplishmentLedgerProposal["entries"][number]) {
  const first = (name: ProposalField["name"]): ProposedField =>
    entry.fields.find((field) => field.name === name) ?? noField;
  return {
    subjectNumber: entry.subjectNumber,
    roleFactNumbers: entry.roleFactNumbers,
    strength: entry.strength,
    action: first("action"),
    part: first("part"),
    scale: first("scale"),
    outcome: first("outcome"),
    consequence: first("consequence"),
    skills: entry.fields.filter((field) => field.name === "skill") as readonly ProposedField[],
  };
}

/** All of a stored entry's words, to tell which facts it carries. */
const entryText = (entry: AccomplishmentLedgerEntry) =>
  [entry.action, entry.scale, entry.outcome, entry.consequence, ...entry.skills]
    .flatMap((field) => (field === null ? [] : [field.value]))
    .join(" ");

const clip = (text: string) => text.trim().slice(0, maximumAccomplishmentLedgerTextLength);

function uniform(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[‘’ʼ]/gu, "'")
    .replace(/[“”]/gu, '"')
    .replace(/[‐‑‒–—]/gu, "-")
    .replace(/[*_`#>]/gu, "")
    .replace(/\s+/gu, " ")
    .trim()
    .toLocaleLowerCase("en-US");
}

/**
 * Fact categories that mark a subject as one that can hold accomplishments: a role, an employer,
 * a project or a stated achievement. A subject with none of them, such as a certificate, a course
 * or a language, gets no call of its own (#3626); it is still listed so calls can tell it apart.
 */
const accomplishmentSubjectCategories: ReadonlySet<string> = new Set([
  "role",
  "employer",
  "project",
  "achievement",
]);

/** The subjects that get a call of their own, by id. */
export function accomplishmentLedgerCallSubjects(
  facts: readonly CanonicalCandidateProfileFact[],
): readonly string[] {
  return subjectsOf(facts).filter((subjectId) =>
    facts.some(
      (fact) => fact.subjectId === subjectId && accomplishmentSubjectCategories.has(fact.category),
    ),
  );
}

/** Subjects in first-seen order of the profile's facts. */
function subjectsOf(facts: readonly CanonicalCandidateProfileFact[]): readonly string[] {
  return [
    ...new Set(facts.flatMap((fact) => (fact.subjectId === undefined ? [] : [fact.subjectId]))),
  ];
}

function subjectLabel(subjectId: string, facts: readonly CanonicalCandidateProfileFact[]): string {
  const of = (category: string) =>
    facts.find((fact) => fact.subjectId === subjectId && fact.category === category)?.value;
  const held = [of("role"), of("employer")].filter((value) => value !== undefined).join(" at ");
  if (held !== "") return held;
  // A project with no role or employer is named by its own description, never by its id: an
  // unnamed subject of product descriptions got an empty answer (#3726).
  const described = facts
    .filter((fact) => fact.subjectId === subjectId && fact.category === "project")
    .sort(
      (left, right) =>
        Number(/description|name|title/iu.test(right.field)) -
        Number(/description|name|title/iu.test(left.field)),
    )[0]?.value;
  if (described !== undefined) {
    return `Project: ${described.trim().slice(0, maximumSubjectLabelLength)}`;
  }
  // Achievements with no role, employer or project fact: named by what the facts are about (#3728).
  const about = [
    ...new Set(
      facts
        .filter((fact) => fact.subjectId === subjectId && fact.category === "achievement")
        .map((fact) => fact.field.trim())
        .filter((field) => field !== "" && field !== "achievement"),
    ),
  ].join("; ");
  return about === "" ? subjectId : `Project: ${about.slice(0, maximumSubjectLabelLength)}`;
}

const maximumSubjectLabelLength = 200;

/** Pattern ids the extended ledger does not hold yet, in order. */
function freshPatternIds(earlier: readonly { readonly id: string }[], count: number): string[] {
  const taken = new Set(earlier.map((pattern) => pattern.id));
  const ids: string[] = [];
  for (let number = earlier.length + 1; ids.length < count; number += 1) {
    if (!taken.has(`pattern-${number}`)) ids.push(`pattern-${number}`);
  }
  return ids;
}

/**
 * The most calls one subject gets. A role that holds several projects, read from long sources,
 * gets a short first answer; each follow-up call is shown what is listed and asked for the rest
 * (#3710).
 */
export const maximumAccomplishmentLedgerPasses = 3;

/** A call that lists fewer entries than this is the subject's last. */
export const minimumEntriesForAnotherLedgerPass = 3;

export async function deriveAccomplishmentLedger(
  command: DeriveAccomplishmentLedgerCommand,
  extractor: AccomplishmentLedgerExtractionPort,
): Promise<AccomplishmentLedgerDerivation> {
  const { facts } = command.profile;
  const subjectIds = subjectsOf(facts);
  const placedFacts = facts.filter((fact) => fact.subjectId !== undefined);
  const request = {
    operationId: command.operationId,
    subjects: subjectIds.map((id, index) => ({
      number: index + 1,
      label: subjectLabel(id, facts),
    })),
    facts: placedFacts.map((fact, index) => ({
      number: index + 1,
      subjectNumber: subjectIds.indexOf(fact.subjectId as string) + 1,
      category: fact.category,
      field: fact.field,
      value: fact.value,
    })),
    sources: command.sources.map((source, index) => ({ number: index + 1, text: source.text })),
    ...(command.signal === undefined ? {} : { signal: command.signal }),
  };
  // One call per subject keeps each answer short enough to finish; entry numbers are local to
  // a call, so they are shifted into one list here.
  const entriesSoFar: AccomplishmentLedgerProposal["entries"][number][] = [];
  const patternsSoFar: AccomplishmentLedgerProposal["patterns"][number][] = [];
  const extended = command.extend;
  const listedBefore = (subjectId: string) =>
    (extended?.entries ?? [])
      .filter((entry) => entry.subjectId === subjectId)
      .map((entry) => entry.action.value);
  const textsBefore = (subjectId: string) =>
    (extended?.entries ?? []).filter((entry) => entry.subjectId === subjectId).map(entryText);
  const unlistedFacts = (subjectNumber: number, texts: readonly string[]) =>
    request.facts
      .filter((fact) => fact.subjectNumber === subjectNumber && isUnlistedFact(fact, texts))
      .map(({ number }) => number);
  // An extension asks the subjects that hold no entry, those with a fact no entry carries
  // (#4023), and, while the ledger is under half full, those whose list is long enough to have
  // been cut short (#3726).
  const roomForLongLists = (extended?.entries.length ?? 0) < maximumAccomplishmentLedgerEntries / 2;
  const callSubjects = new Set(
    accomplishmentLedgerCallSubjects(facts).filter((subjectId) => {
      if (extended === undefined) return true;
      const listed = listedBefore(subjectId).length;
      return (
        listed === 0 ||
        (roomForLongLists && listed >= minimumEntriesForAnotherLedgerPass) ||
        unlistedFacts(subjectIds.indexOf(subjectId) + 1, textsBefore(subjectId)).length > 0
      );
    }),
  );
  let emptySubjects = 0;
  let repeatedEntries = 0;
  const emptySubjectReasons: {
    subjectNumber: number;
    reason: AccomplishmentLedgerNoEntriesReason | "unstated";
  }[] = [];
  command.onPlan?.({
    calls: callSubjects.size,
    repeatedInputCharacters: JSON.stringify({
      subjects: request.subjects,
      facts: request.facts,
      sources: request.sources,
    }).length,
  });
  command.signal?.throwIfAborted();
  for (const subject of request.subjects) {
    if (!callSubjects.has(subjectIds[subject.number - 1] as string)) continue;
    command.signal?.throwIfAborted();
    const subjectId = subjectIds[subject.number - 1] as string;
    const listed: string[] = listedBefore(subjectId);
    const texts: string[] = [...textsBefore(subjectId)];
    const asked = new Set<number>();
    // A subject with nothing listed gets a first call, in an extension too.
    const firstPass = listed.length === 0 ? 1 : 2;
    for (let pass = firstPass; pass <= maximumAccomplishmentLedgerPasses; pass += 1) {
      command.signal?.throwIfAborted();
      const unlisted = pass === 1 ? [] : unlistedFacts(subject.number, texts);
      for (const number of unlisted) asked.add(number);
      const answer = accomplishmentLedgerAnswerSchema.parse(
        await extractor.extract({
          ...request,
          operationId:
            pass === 1
              ? `${command.operationId}-${subject.number}`
              : `${command.operationId}-${subject.number}-more-${pass - 1}`,
          subjectNumber: subject.number,
          ...(pass === 1 ? {} : { alreadyListed: [...listed] }),
          ...(unlisted.length === 0 ? {} : { unlistedFactNumbers: unlisted }),
        }),
      );
      if (pass === 1 && answer.entries.length === 0) {
        emptySubjects += 1;
        emptySubjectReasons.push({
          subjectNumber: subject.number,
          reason: answer.noEntriesReason ?? "unstated",
        });
      }
      // A follow-up call often rewords what it was told is listed: a repeat is no entry (#4026).
      const added: typeof answer.entries = [];
      const positions = new Map<number, number>();
      answer.entries.forEach((entry, index) => {
        const action = entry.fields.find((field) => field.name === "action")?.value ?? "";
        const text = entry.fields
          .filter((field) => field.name !== "part")
          .map((field) => field.value)
          .join(" ");
        if (pass > 1 && repeatsListedEntry({ action, text }, texts)) {
          repeatedEntries += 1;
          return;
        }
        added.push(entry);
        positions.set(index + 1, entriesSoFar.length + added.length);
        texts.push(text);
      });
      const shift = (numbers: readonly number[]) =>
        numbers.flatMap((number) => positions.get(number) ?? []);
      for (const entry of added) {
        entriesSoFar.push({
          ...entry,
          subjectNumber: subject.number,
          fields: entry.fields.map((field) => ({
            ...field,
            entryNumbers: shift(field.entryNumbers),
          })),
        });
        listed.push(entry.fields.find((field) => field.name === "action")?.value.trim() ?? "");
      }
      for (const pattern of answer.patterns) {
        patternsSoFar.push({ ...pattern, entryNumbers: shift(pattern.entryNumbers) });
      }
      // A short answer means the subject is small or now exhausted: no further call, unless a
      // fact it was never asked about is still carried by no entry (#4023). An empty first answer
      // gave its reason, and is left to an extension.
      const unasked =
        added.length > 0 &&
        unlistedFacts(subject.number, texts).some((number) => !asked.has(number));
      if (added.length < minimumEntriesForAnotherLedgerPass && !unasked) break;
    }
  }
  const proposal = { entries: entriesSoFar, patterns: patternsSoFar };
  const sourceTexts = new Map(
    command.sources.map((source) => [JSON.stringify(source.reference), uniform(source.text)]),
  );
  const quoteFound =
    command.quoteFound ??
    ((source: CanonicalCandidateProfileProvenanceReference, quote: string) =>
      sourceTexts.get(JSON.stringify(source))?.includes(uniform(quote)) === true);
  const factAt = (number: number) => placedFacts[number - 1]?.id;
  const factIdsOf = (numbers: readonly number[]) =>
    [...new Set(numbers.flatMap((number) => factAt(number) ?? []))].slice(
      0,
      maximumAccomplishmentLedgerReferences,
    );

  let quotesInferred = 0;
  let fieldsDropped = 0;
  let droppedEntries = 0;
  const earlier = extended?.entries ?? [];
  const takenIds = new Set(earlier.map((entry) => entry.id));
  let nextId = earlier.length;
  const freshId = () => {
    do nextId += 1;
    while (takenIds.has(`accomplishment-${nextId}`));
    return `accomplishment-${nextId}`;
  };
  // A nearly full ledger shares its room between the subjects (#3720).
  const withinRoom = proposalPositionsWithinRoom(
    proposal.entries.map((entry) => entry.subjectNumber),
    Math.max(0, maximumAccomplishmentLedgerEntries - earlier.length),
  );
  const kept = proposal.entries.map(entryFields);
  droppedEntries += kept.length - withinRoom.size;
  // Entry positions in the proposal, mapped to the ids of the entries that survive.
  const idAt = new Map<number, string>();
  const survivors: { readonly position: number; readonly proposed: (typeof kept)[number] }[] = [];
  kept.forEach((proposed, index) => {
    if (!withinRoom.has(index)) return;
    const subjectId = subjectIds[proposed.subjectNumber - 1];
    const roleFactIds = factIdsOf(proposed.roleFactNumbers).filter(
      (id) => facts.find((fact) => fact.id === id)?.subjectId === subjectId,
    );
    if (subjectId === undefined || proposed.action.value.trim() === "") {
      droppedEntries += 1;
      return;
    }
    const fallback =
      roleFactIds.length > 0
        ? roleFactIds
        : factIdsOf(
            placedFacts.flatMap((fact, at) => (fact.subjectId === subjectId ? [at + 1] : [])),
          );
    if (fallback.length === 0) {
      droppedEntries += 1;
      return;
    }
    idAt.set(index + 1, freshId());
    survivors.push({ position: index + 1, proposed });
  });

  const entries: AccomplishmentLedgerEntry[] = survivors.map(({ position, proposed }) => {
    const id = idAt.get(position) as string;
    const subjectId = subjectIds[proposed.subjectNumber - 1] as string;
    const subjectFacts = factIdsOf(
      placedFacts.flatMap((fact, at) => (fact.subjectId === subjectId ? [at + 1] : [])),
    );
    const roleFactIds = factIdsOf(proposed.roleFactNumbers).filter((factId) =>
      subjectFacts.includes(factId),
    );
    const placing = roleFactIds.length > 0 ? roleFactIds : subjectFacts;
    const entryIdsOf = (numbers: readonly number[]) =>
      [...new Set(numbers.flatMap((number) => idAt.get(number) ?? []))].filter(
        (entryId) => entryId !== id,
      );
    /** A field as the ledger keeps it, or `undefined` when it has no honest ground. */
    function mapField<Value>(proposedField: ProposedField, value: Value, required: boolean) {
      const inferred = () => {
        const readsFrom = {
          entryIds: entryIdsOf(proposedField.entryNumbers),
          factIds: factIdsOf(proposedField.factNumbers),
        };
        if (readsFrom.entryIds.length + readsFrom.factIds.length === 0) {
          return required
            ? { basis: "inferred" as const, value, readsFrom: { entryIds: [], factIds: placing } }
            : undefined;
        }
        return { basis: "inferred" as const, value, readsFrom };
      };
      if (proposedField.basis === "none") return undefined;
      if (proposedField.basis === "inferred") return inferred();
      const source = command.sources[proposedField.sourceNumber - 1]?.reference;
      const excerpt = clip(proposedField.excerpt);
      const grounded =
        source !== undefined &&
        excerpt !== "" &&
        quoteFound(source, excerpt) &&
        (typeof value !== "string" ||
          ledgerNumbers(value).every((number) => ledgerNumbers(excerpt).includes(number)));
      if (grounded) return { basis: "quoted" as const, value, excerpt, source };
      // A number the evidence lacks is never kept, not even as an inference.
      if (typeof value === "string" && ledgerNumbers(value).length > 0 && !required) {
        fieldsDropped += 1;
        return undefined;
      }
      quotesInferred += 1;
      return required
        ? { basis: "inferred" as const, value, readsFrom: { entryIds: [], factIds: placing } }
        : inferred();
    }
    const text = (proposedField: ProposedField, required: boolean) =>
      proposedField.value.trim() === ""
        ? undefined
        : (mapField(proposedField, clip(proposedField.value), required) as
            | AccomplishmentLedgerTextField
            | undefined);
    const optional = (proposedField: ProposedField) => text(proposedField, false) ?? null;
    const action = text(proposed.action, true) as AccomplishmentLedgerTextField;
    const part =
      (isPart(proposed.part.value)
        ? mapField(proposed.part, proposed.part.value, true)
        : undefined) ??
      ({
        basis: "inferred",
        value: "contributed",
        readsFrom: { entryIds: [], factIds: placing },
      } as const);
    return {
      id,
      subjectId,
      roleFactIds: placing,
      action,
      part: part as AccomplishmentLedgerEntry["part"],
      scale: optional(proposed.scale),
      outcome: optional(proposed.outcome),
      consequence: optional(proposed.consequence),
      skills: proposed.skills
        .flatMap((skill) => text(skill, false) ?? [])
        .slice(0, maximumAccomplishmentLedgerSkills),
      strength: proposed.strength,
    };
  });

  const patterns = proposal.patterns.flatMap((pattern) => {
    const entryIds = [...new Set(pattern.entryNumbers.flatMap((number) => idAt.get(number) ?? []))];
    return pattern.text.trim() === "" || entryIds.length < 2
      ? []
      : [
          {
            kind: pattern.kind,
            text: clip(pattern.text),
            entryIds: entryIds.slice(0, maximumAccomplishmentLedgerReferences),
          },
        ];
  });
  const earlierPatterns = extended?.patterns ?? [];
  const keptPatterns = patterns.slice(
    0,
    Math.max(0, maximumAccomplishmentLedgerPatterns - earlierPatterns.length),
  );

  const ledger = accomplishmentLedgerSchema.parse({
    schemaVersion: accomplishmentLedgerSchemaVersion,
    id: command.ledgerId,
    version: command.version,
    ...(extended === undefined ? {} : { parentVersion: extended.version }),
    createdAt: command.createdAt,
    profile: {
      id: command.profile.id,
      version: command.profile.version,
      checksum: command.profile.checksum,
    },
    entries: [...earlier, ...entries],
    patterns: [
      ...earlierPatterns,
      ...keptPatterns.map((pattern, index) => ({
        id: freshPatternIds(earlierPatterns, keptPatterns.length)[index] as string,
        ...pattern,
      })),
    ],
  });
  const check = checkAccomplishmentLedger(ledger, {
    subjectIds: new Set(subjectIds),
    factIds: new Set(facts.map((fact) => fact.id)),
    quoteFound,
  });
  if (!check.ok) throw new Error("The derived accomplishment ledger failed its own check.");
  return {
    ledger,
    notes: {
      proposedEntries: proposal.entries.length,
      emptySubjects,
      emptySubjectReasons,
      droppedEntries,
      repeatedEntries,
      quotesInferred,
      fieldsDropped,
      droppedPatterns: proposal.patterns.length - keptPatterns.length,
    },
  };
}
