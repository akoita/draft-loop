/*
 * Where the entries of an accomplishment ledger belong, read from the profile's facts. A profile
 * often holds one job as several subjects, one per document that tells it: the employer in one,
 * the client in another, the title in a third. Employment subjects with the same first and last
 * years are one job, as the career profile's screen groups them.
 */

/** The part of a profile fact that places a subject. */
export interface PlacingFact {
  readonly category: string;
  readonly subjectId?: string | undefined;
  readonly value: string;
}

export interface LedgerPlace {
  /** The same for every subject that tells the same job. */
  readonly key: string;
  /** Whether the subject is a known job: it names an employer, or a role with its years. */
  readonly job: boolean;
}

/** Longer than any stated period: a date fact this long is a sentence about something else. */
const maximumPeriodLength = 40;
const openEnd = /present|current|now|aujourd|ongoing|en cours/iu;

function yearSpan(periods: readonly string[]): string | undefined {
  const years = periods.flatMap((period) =>
    [...period.matchAll(/\b(?:19|20)\d{2}\b/gu)].map(([year]) => Number(year)),
  );
  if (years.length === 0) return undefined;
  const end = periods.some((period) => openEnd.test(period)) ? "open" : Math.max(...years);
  return `${Math.min(...years)}-${end}`;
}

/** The place of each subject; one the facts do not know stands on its own. */
export function ledgerPlaces(facts: readonly PlacingFact[]): (subjectId: string) => LedgerPlace {
  const held = new Map<string, { role: boolean; employer: boolean; periods: string[] }>();
  for (const { category, subjectId, value } of facts) {
    if (subjectId === undefined) continue;
    const subject = held.get(subjectId) ?? { role: false, employer: false, periods: [] };
    if (category === "role") subject.role = true;
    if (category === "employer") subject.employer = true;
    const period = value.trim();
    if (category === "date" && period.length <= maximumPeriodLength && !period.endsWith(".")) {
      subject.periods.push(period);
    }
    held.set(subjectId, subject);
  }
  return (subjectId) => {
    const subject = held.get(subjectId);
    if (subject === undefined) return { key: `subject:${subjectId}`, job: false };
    const span = subject.role || subject.employer ? yearSpan(subject.periods) : undefined;
    return {
      key: span === undefined ? `subject:${subjectId}` : `years:${span}`,
      // A role alone, such as the title at the top of a CV, may tell the work of any job.
      job: subject.employer || span !== undefined,
    };
  };
}
