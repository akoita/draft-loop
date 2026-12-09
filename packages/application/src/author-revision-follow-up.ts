import type { AuthorRequest } from "@draft-loop/orchestrator";
import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import type { DraftArtifact } from "@draft-loop/schemas";

import {
  buildPatchedRevision,
  type PatchedRevision,
  type PatchedRevisionInputs,
  withAddedUsage,
} from "./author-targeted-revision.js";

/*
 * Follow-up patches of an adjudicated revision (#3714). One patch request reliably answers two or
 * three accepted findings whatever the prompt asks: on a staging review thirteen were accepted and
 * the patch named one. Each edit names the accepted findings it addresses, so the findings no edit
 * named are known without a model. They are asked again a few at a time, against the draft the
 * earlier patches produced, until none is left, a request answers none, or the calls run out.
 */

/** The most follow-up patch requests one revision makes after its first patch. */
export const maximumRevisionFollowUps = 3;

/** How many unanswered findings one follow-up request carries. */
export const revisionFollowUpGroupSize = 4;

type PendingAdjudication = NonNullable<AuthorRequest["pendingAdjudication"]>;

/** The accepted findings, in plan order, that none of these edits names. */
export function unansweredAcceptedFindingIds(
  pendingAdjudication: PendingAdjudication,
  edits: readonly { readonly findingIds: readonly string[] }[],
): readonly string[] {
  const answered = new Set(edits.flatMap(({ findingIds }) => findingIds));
  return pendingAdjudication.plan.decisions
    .filter(({ disposition, findingId }) => disposition === "accept" && !answered.has(findingId))
    .map(({ findingId }) => findingId);
}

/** The next findings to ask about: the first few still unanswered. */
export function nextRevisionFollowUpGroup(unanswered: readonly string[]): readonly string[] {
  return unanswered.slice(0, revisionFollowUpGroupSize);
}

/**
 * The adjudication a follow-up request carries: the same report, with only this group's decisions.
 * The author is told to answer every accepted finding, so it sees only the ones still open.
 */
export function adjudicationForFollowUp(
  pendingAdjudication: PendingAdjudication,
  group: readonly string[],
): PendingAdjudication {
  const asked = new Set(group);
  return {
    ...pendingAdjudication,
    plan: {
      ...pendingAdjudication.plan,
      decisions: pendingAdjudication.plan.decisions.filter(({ findingId }) => asked.has(findingId)),
    },
  };
}

export interface FollowedRevision {
  readonly response: ModelResponse<JsonObject>;
  readonly artifact: DraftArtifact;
  readonly droppedEdits: number;
  /** How many follow-up patches were applied. */
  readonly followUps: number;
}

/**
 * Ask again for the accepted findings the first patch left unnamed. A follow-up that fails, cannot
 * be used or names none of its findings ends the loop and keeps the draft reached so far: the
 * first patch already stands, so a later failure never costs the revision. Its bill is added when
 * the request returned.
 */
export async function followUpRevisionPatches(input: {
  readonly pendingAdjudication: AuthorRequest["pendingAdjudication"];
  readonly first: {
    readonly response: ModelResponse<JsonObject>;
    readonly patched: PatchedRevision;
  };
  readonly askForPatch: (
    adjudication: PendingAdjudication,
    revisedArtifact: DraftArtifact,
  ) => Promise<ModelResponse<JsonObject>>;
  readonly patchInputs: Omit<PatchedRevisionInputs, "currentArtifact" | "acceptedFindingIds">;
}): Promise<FollowedRevision> {
  const { pendingAdjudication, first } = input;
  let state: FollowedRevision = {
    response: first.response,
    artifact: first.patched.artifact,
    droppedEdits: first.patched.droppedEdits,
    followUps: 0,
  };
  if (pendingAdjudication === undefined) return state;
  let unanswered = unansweredAcceptedFindingIds(pendingAdjudication, first.patched.edits);
  for (let call = 0; call < maximumRevisionFollowUps && unanswered.length > 0; call += 1) {
    const group = nextRevisionFollowUpGroup(unanswered);
    let response: ModelResponse<JsonObject>;
    try {
      response = await input.askForPatch(
        adjudicationForFollowUp(pendingAdjudication, group),
        state.artifact,
      );
    } catch {
      // Out of budget or a provider failure: the draft reached so far is the revision.
      return state;
    }
    const billed = withAddedUsage(response, state.response);
    const patched = buildPatchedRevision(response, {
      ...input.patchInputs,
      currentArtifact: state.artifact,
      acceptedFindingIds: group,
    });
    if (!patched.ok) return { ...state, response: withAddedUsage(state.response, response) };
    const asked = new Set(group);
    const answered = new Set(patched.edits.flatMap(({ findingIds }) => findingIds));
    state = {
      response: billed,
      artifact: patched.artifact,
      droppedEdits: state.droppedEdits + patched.droppedEdits,
      followUps: state.followUps + 1,
    };
    // A finding asked once is not asked again: the author answered it or could not.
    unanswered = unanswered.filter((id) => !asked.has(id));
    if (![...asked].some((id) => answered.has(id))) return state;
  }
  return state;
}
