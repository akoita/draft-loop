import { t } from "@lingui/core/macro";
/**
 * What the Accomplishments section of the career profile shows (#3526): the ledger's entries
 * grouped by role, each role named from its profile facts, and one line on where the build
 * stands. Pure functions, so the wording is tested without rendering.
 */

import type {
  LedgerEntryView,
  LedgerPart,
  LedgerScreenView,
  LedgerStrength,
} from "./accomplishment-ledger-contract.js";
import type { CanonicalCandidateProfileFactResult } from "./bridge.js";

export interface LedgerRoleGroup {
  readonly subjectId: string;
  readonly title: string;
  readonly entries: readonly LedgerEntryView[];
}

export const ledgerPartLabels = (): Readonly<Record<LedgerPart, string>> => ({
  owned: t`Owned it`,
  led: t`Led it`,
  contributed: t`Contributed`,
});

export const ledgerStrengthLabels = (): Readonly<Record<LedgerStrength, string>> => ({
  "measured-outcome": t`Measured outcome`,
  "stated-outcome": t`Stated outcome`,
  "activity-only": t`No stated outcome`,
});

/** Shown text without the Markdown emphasis marks evidence often carries. */
export function plainLedgerText(text: string): string {
  return text
    .replace(/\*\*|__/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

const projectNameLimit = 80;

/** A project's short name: its first clause, without emphasis marks. */
function projectName(value: string): string {
  const plain = plainLedgerText(value);
  const clause = plain.split(/[,.;:(]|\s[—–-]\s/u)[0]?.trim() ?? plain;
  const name = clause === "" ? plain : clause;
  return name.length <= projectNameLimit
    ? name
    : `${name.slice(0, projectNameLimit - 1).trimEnd()}…`;
}

interface SubjectFacts {
  readonly role?: string;
  readonly employer?: string;
  readonly project?: string;
  readonly dates: readonly string[];
}

/** Narrative words that mark a fact as a sentence about the person, not a heading. */
const sentencePattern =
  /\b(he|she|his|her|they|their|became|remained|until|took|also|joined|left|was|were|has|have|had)\b/iu;
const headingLimit = 60;
const dateLimit = 30;

/** A value fit for a heading: short, and not a sentence about the person. */
const headingLike = (value: string, limit: number) =>
  value.length <= limit && !sentencePattern.test(value) && !/\.$/u.test(value);

/** The first value fit for a heading, else the shortest one. */
function headingValue(values: readonly string[]): string | undefined {
  return (
    values.find((value) => headingLike(value, headingLimit)) ??
    [...values].sort((left, right) => left.length - right.length)[0]
  );
}

/** Dates fit for a heading: a stated range first, else up to two single dates. */
function headingDates(values: readonly string[]): readonly string[] {
  const clean = [...new Set(values)].filter((value) => headingLike(value, dateLimit));
  const range = clean.find((value) => /\s(to|-|–|—|à|au)\s/iu.test(value));
  return range === undefined ? clean.slice(0, 2) : [range];
}

function subjectFacts(
  subjectId: string,
  facts: readonly CanonicalCandidateProfileFactResult[],
): SubjectFacts {
  const of = (category: string) =>
    facts
      .filter((fact) => fact.subjectId === subjectId && fact.category === category)
      .map((fact) => plainLedgerText(fact.value))
      .filter((value) => value !== "");
  const role = headingValue(of("role"));
  const employer = headingValue(of("employer"));
  const [project] = of("project");
  return {
    ...(role === undefined ? {} : { role }),
    ...(employer === undefined ? {} : { employer }),
    ...(project === undefined ? {} : { project }),
    dates: headingDates(of("date")),
  };
}

const presentPattern = /present|current|now|aujourd|ongoing|en cours/iu;

/** The first and last years a subject's dates name; an open end counts as now. */
export function ledgerYearSpan(
  dates: readonly string[],
): { readonly start: number; readonly end: number } | undefined {
  const years = dates.flatMap((date) =>
    [...date.matchAll(/\b(19|20)\d{2}\b/gu)].map((m) => Number(m[0])),
  );
  if (years.length === 0) return undefined;
  const open = dates.some((date) => presentPattern.test(date));
  return { start: Math.min(...years), end: open ? 9999 : Math.max(...years) };
}

/**
 * The role's name from its subject's facts: title, employer and dates, or the project's short
 * name; the cited facts, cleaned and shortened, when the subject names neither.
 */
export function ledgerRoleTitle(
  entry: LedgerEntryView,
  facts: readonly CanonicalCandidateProfileFactResult[],
): string {
  const subject = subjectFacts(entry.subjectId, facts);
  const dates = subject.dates.length === 0 ? undefined : subject.dates.join(" to ");
  if (subject.role !== undefined || subject.employer !== undefined) {
    return [subject.role, subject.employer, dates].filter((part) => part !== undefined).join(" · ");
  }
  if (subject.project !== undefined) {
    return [projectName(subject.project), dates].filter((part) => part !== undefined).join(" · ");
  }
  const byId = new Map(facts.map((fact) => [fact.id, fact.value]));
  const values = entry.roleFactIds
    .map((id) => byId.get(id))
    .filter((value): value is string => value !== undefined && value.trim() !== "")
    .map(projectName);
  const fit = [...new Set(values.filter((value) => headingLike(value, headingLimit)))];
  const name = fit.length > 0 ? fit.slice(0, 3).join(" · ") : headingValue(values);
  return name === undefined ? t`Role ${entry.subjectId}` : name;
}

/** How much a title says: a title with role, employer and dates names its group best. */
const titleWeight = (subject: SubjectFacts) =>
  (subject.role === undefined ? 0 : 2) +
  (subject.employer === undefined ? 0 : 2) +
  (subject.dates.length === 0 ? 0 : 1);

/**
 * Entries grouped by role (#3660). Employment subjects with the same first and last years are
 * one job told several ways (employer, client, title), so they share a group. Groups run newest
 * first; undated ones follow in the ledger's order.
 */
export function ledgerRoleGroups(
  entries: readonly LedgerEntryView[],
  facts: readonly CanonicalCandidateProfileFactResult[],
): readonly LedgerRoleGroup[] {
  interface Group {
    subjectId: string;
    title: string;
    weight: number;
    span: { readonly start: number; readonly end: number } | undefined;
    order: number;
    entries: LedgerEntryView[];
  }
  const groups = new Map<string, Group>();
  for (const entry of entries) {
    const subject = subjectFacts(entry.subjectId, facts);
    const span = ledgerYearSpan(subject.dates);
    const employment = subject.role !== undefined || subject.employer !== undefined;
    const key =
      employment && span !== undefined
        ? `years:${span.start}-${span.end}`
        : `subject:${entry.subjectId}`;
    const group = groups.get(key);
    const weight = titleWeight(subject);
    if (group === undefined) {
      groups.set(key, {
        subjectId: entry.subjectId,
        title: ledgerRoleTitle(entry, facts),
        weight,
        span,
        order: groups.size,
        entries: [entry],
      });
      continue;
    }
    group.entries.push(entry);
    if (weight > group.weight) {
      group.subjectId = entry.subjectId;
      group.title = ledgerRoleTitle(entry, facts);
      group.weight = weight;
    }
  }
  return [...groups.values()]
    .sort((left, right) => {
      if (left.span === undefined || right.span === undefined) {
        if (left.span !== right.span) return left.span === undefined ? 1 : -1;
        return left.order - right.order;
      }
      return (
        right.span.end - left.span.end ||
        right.span.start - left.span.start ||
        left.order - right.order
      );
    })
    .map(({ subjectId, title, entries: grouped }) => ({ subjectId, title, entries: grouped }));
}

/** Whether the part row says something: an inferred "contributed" is every entry's default. */
export function ledgerPartWorthShowing(part: LedgerEntryView["part"]): boolean {
  return part.value !== "contributed" || part.quote !== undefined || part.stated === true;
}

/** Where the build of the newest reviewed version stands, as one line; undefined when settled. */
export function ledgerBuildMessage(view: LedgerScreenView): string | undefined {
  const build = view.build;
  if (build === undefined) return undefined;
  switch (build.status) {
    case "pending":
      return t`Listing your accomplishments. This can take several minutes on a large profile; you can leave this page and come back.`;
    case "failed":
      return t`The list could not be built. Try again.`;
    case "done":
      switch (build.outcome) {
        case "built":
        case "kept":
          return undefined;
        case "superseded":
          return t`Your profile was reviewed again while the list was being built. List them again.`;
        case "paused":
          return t`Model calls are paused for maintenance. Try again later.`;
        case "over-limit":
          return t`This list costs more than one build may spend, so it was stopped. Nothing was saved.`;
        case "consent-required":
          return t`Allow sending your evidence to the model provider first.`;
        case "not-reviewed":
          return t`Review this profile first.`;
        default:
          return t`The list could not be built. Try again.`;
      }
  }
}

/** True while a build waits or runs, so the screen reads again shortly. */
export function ledgerBuildPending(view: LedgerScreenView | null | undefined): boolean {
  return view?.build?.status === "pending";
}
