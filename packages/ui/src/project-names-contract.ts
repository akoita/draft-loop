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

/** The name a person types for one project their documents do not name (#3992). */
export interface ProjectNameAnswerInput {
  readonly workspaceId: string;
  readonly profileId: string;
  readonly subjectId: string;
  readonly name: string;
}

export interface ProjectNameAnswerResult {
  /** The pending suggestion that holds the answer, to accept. */
  readonly suggestionId: string;
}

/** The longest name the server takes. */
export const maximumProjectNameLength = 80;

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

export function validateProjectNameAnswerInput(value: unknown): ProjectNameAnswerInput | undefined {
  const raw = record(value);
  if (
    raw === undefined ||
    Object.keys(raw).some((key) => !["workspaceId", "profileId", "subjectId", "name"].includes(key))
  ) {
    return undefined;
  }
  const workspaceId = identifier(raw.workspaceId);
  const profileId = identifier(raw.profileId);
  const subjectId =
    typeof raw.subjectId === "string" && raw.subjectId !== "" && raw.subjectId.length <= 200
      ? raw.subjectId
      : undefined;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  return workspaceId === undefined ||
    profileId === undefined ||
    subjectId === undefined ||
    name === "" ||
    name.length > maximumProjectNameLength
    ? undefined
    : { workspaceId, profileId, subjectId, name };
}

export function normalizeProjectNameAnswerResult(
  value: unknown,
): ProjectNameAnswerResult | undefined {
  const suggestionId = record(value)?.suggestionId;
  return typeof suggestionId === "string" && /^fsg_[A-Za-z0-9_-]{8,64}$/u.test(suggestionId)
    ? { suggestionId }
    : undefined;
}

/** The part of a profile fact the functions below read. */
interface NamingFact {
  readonly category: string;
  readonly subjectId?: string | undefined;
  readonly field: string;
  readonly value: string;
}

/** A project with no name, as the page lists it. */
export interface UnnamedProjectView {
  readonly subjectId: string;
  /** The project's own description, cut short, so the person knows which one it is. */
  readonly description: string;
}

const descriptionLength = 200;

/**
 * The projects of a profile that have no name, in the profile's order: subjects with a `project`
 * fact and none whose field says name or title with a value of at most 80 characters, as the
 * server counts them. Each is described by its description fact, else its first project fact.
 */
export function unnamedProjectsOf(facts: readonly NamingFact[]): UnnamedProjectView[] {
  const described = new Map<string, { text: string; isDescription: boolean }>();
  const named = new Set<string>();
  for (const fact of facts) {
    if (fact.category !== "project" || fact.subjectId === undefined) continue;
    if (
      /\b(name|title)\b/iu.test(fact.field) &&
      fact.value.trim().length <= maximumProjectNameLength
    ) {
      named.add(fact.subjectId);
    }
    const isDescription = /description/iu.test(fact.field);
    const held = described.get(fact.subjectId);
    if (held === undefined || (isDescription && !held.isDescription)) {
      described.set(fact.subjectId, { text: fact.value.trim(), isDescription });
    }
  }
  return [...described]
    .filter(([subjectId]) => !named.has(subjectId))
    .map(([subjectId, { text }]) => ({
      subjectId,
      description:
        text.length > descriptionLength ? `${text.slice(0, descriptionLength - 1)}…` : text,
    }));
}

/** How many projects of a profile have no name. */
export function unnamedProjectCount(facts: readonly NamingFact[]): number {
  return unnamedProjectsOf(facts).length;
}
