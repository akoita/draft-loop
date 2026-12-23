import type { JsonObject, ModelRequest } from "@draft-loop/providers";
import type { CanonicalCandidateProfileExtractionProposal } from "@draft-loop/schemas";

import { statedPassages, statedWords } from "./stated-passages.js";

/*
 * The passages an extraction call left without a fact (#4022). A dense bullet often states several
 * accomplishments and gives one fact, so after each call the application looks for the text no
 * fact quotes and asks for it once more. Finding it takes no model call.
 */

/** Uncovered text shorter than this in all is not worth a call. */
export const minimumUncoveredCharacters = 120;

/** The share of a passage its quotes must hold for the passage to count as read. */
const coveredShare = 0.5;

const normalized = (text: string) => statedWords(text).join(" ");

/** The passages of `text` no quote covers, in order, as exact substrings of it. */
export function uncoveredPassages(text: string, quotes: readonly string[]): readonly string[] {
  const read = [...new Set(quotes.map(normalized))].filter((quote) => quote !== "");
  return statedPassages(text).filter((passage) => {
    const words = normalized(passage);
    if (read.some((quote) => quote.includes(words))) return false;
    const held = read
      .filter((quote) => words.includes(quote))
      .reduce((sum, quote) => sum + quote.length, 0);
    return held < words.length * coveredShare;
  });
}

export const uncoveredPassagesInstructions = [
  "This is a follow-up on supplied text an earlier call already read. input.uncoveredPassages lists the passages of it that gave no fact.",
  "Return only facts whose evidence quote is in one of those passages; every other fact is already kept.",
  "Here each passage that states work done, how it was done, a decision, a result, a measurement, a credential or a skill is its own entry, even when it stands in the same bullet or paragraph as another. This replaces the rule that keeps an entry's several claims in one fact.",
  "Give no fact for a passage that is an instruction, a question, a note about writing a CV or an application, a job description, or something the text says is not established or must not be claimed.",
  "input.knownSubjects lists the subjectKeys already in use and what each one names: reuse exactly that subjectKey for the same entity.",
  "Return empty facts and issues when the passages state nothing to keep.",
].join(" ");

const namingCategories = ["employer", "project", "role"] as const;
const maximumSubjectNameCharacters = 160;

function knownSubjects(batch: CanonicalCandidateProfileExtractionProposal) {
  const names = new Map<string, string>();
  for (const category of namingCategories) {
    for (const fact of batch.facts) {
      if (fact.subjectKey === undefined || fact.category !== category) continue;
      if (names.has(fact.subjectKey)) continue;
      names.set(fact.subjectKey, fact.value.slice(0, maximumSubjectNameCharacters));
    }
  }
  return [...names].map(([subjectKey, name]) => ({ subjectKey, name }));
}

/** The follow-up for what `batch` left unread of `text`, or undefined when little is left. */
export function uncoveredPassagesRequest(
  call: ModelRequest<JsonObject>,
  text: string,
  batch: CanonicalCandidateProfileExtractionProposal,
): ModelRequest<JsonObject> | undefined {
  const passages = uncoveredPassages(
    text,
    batch.facts.flatMap(({ evidence }) => evidence.map(({ quote }) => quote)),
  );
  const characters = passages.reduce((sum, passage) => sum + passage.length, 0);
  if (characters < minimumUncoveredCharacters) return undefined;
  return {
    ...call,
    systemPrompt: `${call.systemPrompt} ${uncoveredPassagesInstructions}`,
    input: {
      ...call.input,
      knownSubjects: knownSubjects(batch),
      uncoveredPassages: [...passages],
    },
  };
}

/**
 * The first call's facts, then the follow-up's new ones under keys of their own. The follow-up's
 * issues are left out: conflicts and duplicates between facts are found locally.
 */
export function withFollowUpFacts(
  batch: CanonicalCandidateProfileExtractionProposal,
  followUp: CanonicalCandidateProfileExtractionProposal,
): CanonicalCandidateProfileExtractionProposal {
  const identity = (fact: CanonicalCandidateProfileExtractionProposal["facts"][number]) =>
    JSON.stringify([fact.category, fact.subjectKey ?? "", normalized(fact.value)]);
  const known = new Set(batch.facts.map(identity));
  const keys = new Set(batch.facts.map(({ key }) => key));
  const added: CanonicalCandidateProfileExtractionProposal["facts"] = [];
  let number = 0;
  for (const fact of followUp.facts) {
    if (known.has(identity(fact))) continue;
    known.add(identity(fact));
    do number += 1;
    while (keys.has(`follow-up-${number}`));
    added.push({ ...fact, key: `follow-up-${number}` });
  }
  return added.length === 0 ? batch : { ...batch, facts: [...batch.facts, ...added] };
}
