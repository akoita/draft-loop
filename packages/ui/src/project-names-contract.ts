/**
 * What "Name my projects" asks and answers (#3990): one pass over the projects a career profile
 * does not name. The names it finds arrive as suggested updates, so the answer only counts them.
 */

export interface ProjectNamesInput {
  readonly workspaceId: string;
  readonly profileId: string;
}

export interface ProjectNamesResult {
  /** Projects with no name in the profile version that was read. */
  readonly unnamedProjects: number;
  /** Names filed as new suggested updates. */
  readonly suggested: number;
  /** Names found that were suggested before, pending or decided. */
  readonly alreadySuggested: number;
}

type Raw = Readonly<Record<string, unknown>>;

const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._:/+@-]{0,127}$/u;

const record = (value: unknown): Raw | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : undefined;

const identifier = (value: unknown): string | undefined =>
  typeof value === "string" && identifierPattern.test(value) ? value : undefined;

const count = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

export function validateProjectNamesInput(value: unknown): ProjectNamesInput | undefined {
  const raw = record(value);
  if (
    raw === undefined ||
    Object.keys(raw).some((key) => !["workspaceId", "profileId"].includes(key))
  ) {
    return undefined;
  }
  const workspaceId = identifier(raw.workspaceId);
  const profileId = identifier(raw.profileId);
  return workspaceId === undefined || profileId === undefined
    ? undefined
    : { workspaceId, profileId };
}

export function normalizeProjectNamesResult(value: unknown): ProjectNamesResult | undefined {
  const raw = record(value);
  const unnamedProjects = count(raw?.unnamedProjects);
  const suggested = count(raw?.suggested);
  const alreadySuggested = count(raw?.alreadySuggested);
  return unnamedProjects === undefined || suggested === undefined || alreadySuggested === undefined
    ? undefined
    : { unnamedProjects, suggested, alreadySuggested };
}

/** The part of a profile fact the count below reads. */
interface NamingFact {
  readonly category: string;
  readonly subjectId?: string | undefined;
  readonly field: string;
  readonly value: string;
}

/**
 * How many projects of a profile have no name: subjects with a `project` fact and none whose
 * field says name or title with a value of at most 80 characters, as the server counts them.
 */
export function unnamedProjectCount(facts: readonly NamingFact[]): number {
  const projects = new Set<string>();
  const named = new Set<string>();
  for (const fact of facts) {
    if (fact.category !== "project" || fact.subjectId === undefined) continue;
    projects.add(fact.subjectId);
    if (/\b(name|title)\b/iu.test(fact.field) && fact.value.trim().length <= 80) {
      named.add(fact.subjectId);
    }
  }
  return projects.size - named.size;
}
