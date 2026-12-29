import type { CanonicalCandidateProfileFact } from "@draft-loop/domain";
import { normalizedFactText } from "@draft-loop/domain/fact-usage";
import {
  alikeStatements,
  disagreeingStatements,
  type RepositoryFact,
  sameStatement,
} from "./repository-fact-extraction.js";
import { repositoryFactValue } from "./repository-fact-source.js";

const stage = /^Is at the (?:alpha|beta|prototype) stage$/u;
const statusAtEnd = / \((?:live|beta|alpha|staging|prototype)\)$/u;

/** Whether what a later read found takes the place of an earlier fact of the same repository. */
function updates(fact: RepositoryFact, held: string): boolean {
  const value = repositoryFactValue(fact);
  if (normalizedFactText(value) === normalizedFactText(held)) return false;
  // The model names the fact; a word in common keeps a wrong pointer from removing another one.
  if (
    fact.replaces !== undefined &&
    normalizedFactText(fact.replaces) === normalizedFactText(held) &&
    alikeStatements(held, value, 0.2)
  ) {
    return true;
  }
  if (stage.test(value) && stage.test(held)) return true;
  if (disagreeingStatements(held, value)) return true;
  return (
    statusAtEnd.test(held) &&
    statusAtEnd.test(value) &&
    statusAtEnd.exec(held)?.[0] !== statusAtEnd.exec(value)?.[0] &&
    sameStatement(held.replace(statusAtEnd, ""), value.replace(statusAtEnd, ""))
  );
}

/**
 * The facts of earlier reads that newer ones update (#4396), each with what takes its place.
 * `earlier` holds only facts this repository's reads added. What the person did stays: a later
 * pull request is more work, not a correction of the one before.
 */
export function updatedRepositoryFacts(
  facts: readonly RepositoryFact[],
  earlier: readonly CanonicalCandidateProfileFact[],
): ReadonlyMap<CanonicalCandidateProfileFact, RepositoryFact> {
  const updated = new Map<CanonicalCandidateProfileFact, RepositoryFact>();
  for (const held of earlier) {
    if (held.field === "name" || held.field === "contribution") continue;
    const next = facts.find((fact) => fact.about === "project" && updates(fact, held.value));
    if (next !== undefined) updated.set(held, next);
  }
  return updated;
}
