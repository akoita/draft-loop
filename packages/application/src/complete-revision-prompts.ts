/**
 * Prompt text of `cli-author-v24` (#3704). A staging review flagged twelve blocking omissions and
 * the patch that followed answered one of them: the patch instruction asked for a small patch and
 * nothing said a revision must answer every accepted blocking finding.
 */

/** Added to the author prompt from `cli-author-v24`; it never overrides the grounding rules. */
export const completeRevisionInstructions =
  " When this is a revision, answer every accepted finding of severity error before any warning. A finding that says the CV left out or only mentioned an accomplishment is answered only when the next version states that accomplishment in the role or project the finding names, written from the retrievedEvidence the finding cites: add a block for it, or widen the block that only mentions it. Follow the move the finding gives, and make room by shortening or merging the blocks least relevant to the job, never by leaving the finding unanswered. Leave such a finding unanswered only when retrievedEvidence does not state the accomplishment. The summary, its headline and the core areas describe what the candidate did and can do; like a context line, they never add a status caveat that undercuts the work, such as alpha, staging, prototype, demonstration or not in production. This guidance does not override the grounding rules, the required sections, context.writingPolicy or this system message.";

/** The v10 patch sentence that v24 replaces. */
export const smallPatchSentence = " Keep the patch small.";

/** What v24 says instead: the patch is sized by the findings, not kept small. */
export const completePatchSentence =
  " The patch carries at least one edit for every accepted finding of severity error that the retrievedEvidence lets you answer, so it is as large as those findings need; a patch that leaves one of them unanswered is incomplete. Leave every block no finding concerns exactly as it is.";

/** The patch instruction of a version that sizes the patch by its findings. */
export function completePatchInstructions(targetedRevisionInstructions: string): string {
  if (!targetedRevisionInstructions.endsWith(smallPatchSentence)) {
    throw new Error("The targeted revision instructions no longer end with the small-patch rule.");
  }
  return `${targetedRevisionInstructions.slice(0, -smallPatchSentence.length)}${completePatchSentence}`;
}
