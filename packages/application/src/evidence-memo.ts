import type { ScoredEvidenceChunk } from "@draft-loop/domain";

/*
 * Checking a draft against its evidence reads every line against hundreds of passages (#4143).
 * A revision checks almost the same draft many times: once for the patch, once for each edit when
 * one edit cannot be used, and again for every cut that fits it to its pages. Only a few lines
 * differ between two of those checks, so the answer for a line that did not change is kept.
 */

const answersByEvidence = new WeakMap<readonly ScoredEvidenceChunk[], Map<string, unknown>>();

/**
 * The answer of `check` for these `inputs` against this evidence, worked out once. `check` must
 * depend on nothing but the inputs and the evidence, and its answer must not be changed by the
 * caller. Answers belong to the evidence array itself, so they never reach another run and are
 * released with it.
 */
export function rememberedForEvidence<Answer>(
  retrievedEvidence: readonly ScoredEvidenceChunk[],
  name: string,
  inputs: readonly unknown[],
  check: () => Answer,
): Answer {
  let answers = answersByEvidence.get(retrievedEvidence);
  if (answers === undefined) {
    answers = new Map();
    answersByEvidence.set(retrievedEvidence, answers);
  }
  const key = JSON.stringify([name, ...inputs]);
  if (answers.has(key)) return answers.get(key) as Answer;
  const answer = check();
  answers.set(key, answer);
  return answer;
}
