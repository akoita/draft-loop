import type { ReviewAction } from "./model.js";

/**
 * The candidate's short direction for the author, sent with Request revision.
 *
 * It steers selection, emphasis and framing for the next round. It is the person's instruction,
 * not career evidence: grounding still applies, so a direction cannot add a fact that the
 * approved evidence does not hold. The bound matches the application's.
 */
export const maximumRevisionDirectionLength = 1_000;

/** Shown in place of the usual note when the run's recorded author prompt cannot take directions. */
export const revisionDirectionsUnavailableNote =
  "Directions need a review started with the current author prompt. Start a new review to use them.";

/**
 * The `request-revision` action for the typed text: no direction field when it is blank, and the
 * extra round only when the person chose the button that names its price (#3649).
 */
export function requestRevisionAction(
  direction: string,
  extraRound = false,
): Extract<ReviewAction, { readonly type: "request-revision" }> {
  const candidateDirection = direction.trim();
  return {
    type: "request-revision",
    ...(candidateDirection === "" ? {} : { candidateDirection }),
    ...(extraRound ? { extraRound: true } : {}),
  };
}

/** Request the revision with the typed directions, then clear the field. */
export function sendRevisionRequest(
  direction: string,
  send: (action: ReturnType<typeof requestRevisionAction>) => void,
  clear: () => void,
  extraRound = false,
): void {
  send(requestRevisionAction(direction, extraRound));
  clear();
}
