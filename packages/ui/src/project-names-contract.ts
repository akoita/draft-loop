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
