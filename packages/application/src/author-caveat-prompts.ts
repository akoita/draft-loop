/*
 * Prompt text of `cli-author-v29`. On a 2026-12-17 staging review (Economy preset), a targeted
 * revision rewrote the candidate's evaluation line with the source's own caveats ("on invented
 * fixtures", "a gate kept disabled"), and the next critique no longer counted the evaluation
 * requirement as covered. v28 only kept caveats out of a role's context line; v29 keeps them out
 * of every line. v28 stays unchanged for runs that recorded it.
 */

/** Added to the author prompt from `cli-author-v29`; it never overrides the grounding rules. */
export const noUndercuttingCaveatInstructions =
  " No line of the CV repeats a caveat from the evidence that undercuts the candidate's work, such as invented, synthetic or sample data, a fixture, a feature kept disabled, a test not yet run, staging, prototype or not in production: state what the candidate built and showed, and leave the caveat out. A caveat is never needed to keep a claim true; when a claim would be false without it, leave that claim out. This guidance does not override the grounding rules, the required sections, context.writingPolicy or this system message.";

/** The v28 guidance with the v29 caveat rule appended. */
export function withNoUndercuttingCaveats(guidance: string): string {
  return `${guidance}${noUndercuttingCaveatInstructions}`;
}
