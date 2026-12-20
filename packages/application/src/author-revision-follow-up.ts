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
 *
 * An automatic round has no accepted findings and its edits name none, so its blocking findings
 * and its warnings about a fact are all asked again, a few at a time (#3717, #3766): which of
 * them the first patch answered is not known, and the author leaves a finding the draft already
 * answers alone.
 */

/** The most follow-up patch requests one revision makes after its first patch. */
export const maximumRevisionFollowUps = 3;

/** How many unanswered findings one follow-up request carries. */
export const revisionFollowUpGroupSize = 4;

/**
 * Wording warnings an automatic round asks again about (#3977): each quotes the line it is about
 * and is answered by rewriting that line, with no fact to add and nothing to move.
 */
export const wordingFollowUpCodes: ReadonlySet<string> = new Set([
  "editorial-fragment",
  "editorial-source-note",
  "editorial-negative-aside",
  "dense-bullet-series",
  "repeated-fact",
  "duplicate-content",
  "unlabelled-skills-line",
]);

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

/**
 * How many times the first patch's cost must remain in the run's budget for a follow-up to start.
 * The critique of the revised draft comes after the revision and must still fit.
 */
export const revisionFollowUpCostReserve = 2;

export interface FollowedRevision {
  readonly response: ModelResponse<JsonObject>;
  readonly artifact: DraftArtifact;
  readonly droppedEdits: number;
  /** Lines the patches wrote that grounding shortened (#3948). */
  readonly shortenedBlocks: number;
  /** How many follow-up patches were applied. */
  readonly followUps: number;
}

/** What a revision's follow-up requests ask about, and how each request is made. */
export interface RevisionFollowUpPlan {
  /** Keys of the findings still to ask about, in order. */
  readonly unanswered: readonly string[];
  /** One patch request about these findings, against this draft. */
  readonly ask: (
    group: readonly string[],
    revisedArtifact: DraftArtifact,
  ) => Promise<ModelResponse<JsonObject>>;
  /** The finding ids the group's edits may name; undefined when edits name none. */
  readonly acceptedFindingIds: (group: readonly string[]) => readonly string[] | undefined;
}

/** The follow-up plan of an adjudicated revision: the accepted findings no edit named. */
export function adjudicatedFollowUpPlan(
  pendingAdjudication: PendingAdjudication,
  firstEdits: readonly { readonly findingIds: readonly string[] }[],
  askForPatch: (
    adjudication: PendingAdjudication,
    revisedArtifact: DraftArtifact,
  ) => Promise<ModelResponse<JsonObject>>,
): RevisionFollowUpPlan {
  return {
    unanswered: unansweredAcceptedFindingIds(pendingAdjudication, firstEdits),
    ask: (group, revisedArtifact) =>
      askForPatch(adjudicationForFollowUp(pendingAdjudication, group), revisedArtifact),
    acceptedFindingIds: (group) => group,
  };
}

/**
 * The follow-up plan of an automatic round: every blocking finding, then every warning about a
 * fact, then every wording warning that names its line, by position. A warning that a claim says
 * more than its evidence (scope, ownership, a number) reaches the first patch among all the
 * round's findings, where it is easily left unanswered, and a wrong fact matters more on a CV than
 * any other warning (#3766). A wording warning quotes the line to rewrite, so one small request
 * answers it; left to the first patch alone, most of them were still there at approval (#3977).
 */
export function automaticFollowUpPlan<
  Finding extends {
    readonly severity: string;
    readonly category?: string | undefined;
    readonly code?: string | undefined;
  },
>(
  findings: readonly Finding[],
  askForPatch: (
    group: readonly Finding[],
    revisedArtifact: DraftArtifact,
  ) => Promise<ModelResponse<JsonObject>>,
): RevisionFollowUpPlan {
  const asked = [
    ...findings.filter(({ severity }) => severity === "error"),
    ...findings.filter(
      ({ severity, category }) => severity !== "error" && category === "factuality",
    ),
    ...findings.filter(
      ({ severity, category, code }) =>
        severity !== "error" &&
        category !== "factuality" &&
        code !== undefined &&
        wordingFollowUpCodes.has(code),
    ),
  ];
  return {
    unanswered: asked.map((_, index) => String(index)),
    ask: (group, revisedArtifact) =>
      askForPatch(
        group.map((key) => asked[Number(key)] as Finding),
        revisedArtifact,
      ),
    acceptedFindingIds: () => undefined,
  };
}

function costOf(response: ModelResponse<JsonObject>): number | null {
  return response.cost.estimatedUsd;
}

/**
 * Ask again for the findings the first patch left open. A follow-up that fails, cannot be used or
 * names none of its findings ends the loop and keeps the draft reached so far: the first patch
 * already stands, so a later failure never costs the revision. Its bill is added when the request
 * returned. No follow-up starts unless the run's remaining budget still holds
 * `revisionFollowUpCostReserve` times the first patch's cost, so the critique that follows fits.
 */
export async function followUpRevisionPatches(input: {
  readonly plan: RevisionFollowUpPlan;
  readonly first: {
    readonly response: ModelResponse<JsonObject>;
    readonly patched: PatchedRevision;
  };
  readonly patchInputs: Omit<PatchedRevisionInputs, "currentArtifact" | "acceptedFindingIds">;
  /** What the run could still spend before this revision's first request; undefined is no limit. */
  readonly remainingCostUsd?: number | undefined;
}): Promise<FollowedRevision> {
  const { plan, first } = input;
  let state: FollowedRevision = {
    response: first.response,
    artifact: first.patched.artifact,
    droppedEdits: first.patched.droppedEdits,
    shortenedBlocks: first.patched.shortenedBlocks,
    followUps: 0,
  };
  const firstCost = costOf(first.response);
  let unanswered = plan.unanswered;
  for (let call = 0; call < maximumRevisionFollowUps && unanswered.length > 0; call += 1) {
    const spent = costOf(state.response);
    if (
      input.remainingCostUsd !== undefined &&
      firstCost !== null &&
      spent !== null &&
      input.remainingCostUsd - spent < firstCost * revisionFollowUpCostReserve
    ) {
      return state;
    }
    const group = nextRevisionFollowUpGroup(unanswered);
    let response: ModelResponse<JsonObject>;
    try {
      response = await plan.ask(group, state.artifact);
    } catch {
      // Out of budget or a provider failure: the draft reached so far is the revision.
      return state;
    }
    const acceptedFindingIds = plan.acceptedFindingIds(group);
    const patched = buildPatchedRevision(response, {
      ...input.patchInputs,
      currentArtifact: state.artifact,
      acceptedFindingIds,
    });
    if (!patched.ok) return { ...state, response: withAddedUsage(state.response, response) };
    state = {
      response: withAddedUsage(response, state.response),
      artifact: patched.artifact,
      droppedEdits: state.droppedEdits + patched.droppedEdits,
      shortenedBlocks: state.shortenedBlocks + patched.shortenedBlocks,
      followUps: state.followUps + 1,
    };
    // A finding asked once is not asked again: the author answered it or could not.
    const asked = new Set(group);
    unanswered = unanswered.filter((key) => !asked.has(key));
    if (acceptedFindingIds !== undefined) {
      const answered = new Set(patched.edits.flatMap(({ findingIds }) => findingIds));
      if (!group.some((id) => answered.has(id))) return state;
    }
  }
  return state;
}
