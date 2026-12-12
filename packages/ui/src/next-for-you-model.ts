import type { ApplicationSummaryView } from "./application-contract.js";
import type { DisplayPreference } from "./display-preference.js";
import { applicationNeedsYou } from "./home-list-model.js";
import {
  type ApplicationStage,
  applicationStage,
  firstJourneyDone,
  followedApplications,
  type NextStepInputs,
} from "./next-step.js";

/** An application whose next move is the person's, with the stage that says which move. */
export interface NextForYouRow {
  readonly application: ApplicationSummaryView;
  readonly stage: ApplicationStage;
}

/** How many applications the strip lists before it only counts them. */
export const nextForYouRowLimit = 3;

/**
 * The Next for you strip on Home (#3821), which takes over from Getting started once the first
 * journey is done: the applications that wait for the person, most recent first.
 */
export type NextForYouView =
  | { readonly kind: "hidden" }
  | {
      readonly kind: "strip";
      /** At most `nextForYouRowLimit` rows; `waiting` counts them all. */
      readonly rows: readonly NextForYouRow[];
      readonly waiting: number;
      /** Listed applications left out because their draft is being written. */
      readonly writing: number;
      /** Listed applications left out because their CV is downloaded. */
      readonly downloaded: number;
    };

/**
 * Who sees the strip: everyone but Show everything, once a CV was downloaded and while at least
 * one listed application waits for them. It never shows while the record is loading.
 */
export function nextForYouView(
  preference: DisplayPreference,
  inputs: Pick<NextStepInputs, "applications">,
): NextForYouView {
  if (preference.mode === "everything") return { kind: "hidden" };
  if (!firstJourneyDone(inputs.applications)) return { kind: "hidden" };
  const staged = followedApplications(inputs.applications).map((application) => ({
    application,
    stage: applicationStage(application),
  }));
  const waiting = staged
    .filter(({ application }) => applicationNeedsYou(application))
    .sort((left, right) => right.application.updatedAt.localeCompare(left.application.updatedAt));
  if (waiting.length === 0) return { kind: "hidden" };
  return {
    kind: "strip",
    rows: waiting.slice(0, nextForYouRowLimit),
    waiting: waiting.length,
    writing: staged.filter(({ stage }) => stage === "drafting").length,
    downloaded: staged.filter(({ stage }) => stage === "done").length,
  };
}
