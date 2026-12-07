import type {
  CanonicalCandidateProfileFactCategory,
  CanonicalCandidateProfileIssueStatus,
} from "@draft-loop/domain";
import type { CanonicalCandidateProfileFactResult } from "./bridge.js";
import { countedNouns } from "./counted-nouns.js";
import { humanizeProfileFieldLabel } from "./profile-presentation.js";

/** Pure helpers that keep a large canonical profile quick to review: folding, filtering, hints. */

/** Profiles with more facts than this start with every category collapsed. */
export const profileFactCollapseThreshold = 40;

export type ProfileFactGroups = readonly (readonly [
  CanonicalCandidateProfileFactCategory,
  readonly CanonicalCandidateProfileFactResult[],
])[];

export interface ProfileFactCategoryView {
  readonly category: CanonicalCandidateProfileFactCategory;
  /** Only the facts that match the current filter. */
  readonly facts: readonly CanonicalCandidateProfileFactResult[];
  readonly totalCount: number;
  readonly open: boolean;
}

export interface ProfileFactProjection {
  readonly categories: readonly ProfileFactCategoryView[];
  readonly matchCount: number;
  readonly totalCount: number;
  readonly filtering: boolean;
}

export function profileFactCategoriesStartOpen(factCount: number): boolean {
  return factCount <= profileFactCollapseThreshold;
}

export function factCountLabel(count: number): string {
  return countedNouns.fact(count);
}

export function issueCountLabel(count: number): string {
  return countedNouns.issue(count);
}

/** Match the readable label or the value, ignoring case and surrounding whitespace in the query. */
export function profileFactMatchesFilter(
  fact: CanonicalCandidateProfileFactResult,
  query: string,
): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === "") return true;
  return (
    humanizeProfileFieldLabel(fact.field).toLocaleLowerCase().includes(needle) ||
    fact.value.toLocaleLowerCase().includes(needle)
  );
}

export function projectProfileFactCategories(
  groups: ProfileFactGroups,
  query: string,
  baseOpen: boolean,
  overrides: ReadonlyMap<CanonicalCandidateProfileFactCategory, boolean>,
): ProfileFactProjection {
  const filtering = query.trim() !== "";
  const categories: ProfileFactCategoryView[] = [];
  let matchCount = 0;
  let totalCount = 0;
  for (const [category, facts] of groups) {
    totalCount += facts.length;
    const matching = filtering
      ? facts.filter((fact) => profileFactMatchesFilter(fact, query))
      : facts;
    matchCount += matching.length;
    if (filtering && matching.length === 0) continue;
    categories.push({
      category,
      facts: matching,
      totalCount: facts.length,
      open: overrides.get(category) ?? (filtering ? true : baseOpen),
    });
  }
  return { categories, matchCount, totalCount, filtering };
}

export function profileIssueGroupStartsOpen(status: CanonicalCandidateProfileIssueStatus): boolean {
  return status === "open";
}
