import { t } from "@lingui/core/macro";
import type { ReviewAction } from "./model.js";

/**
 * An earlier run of the reviewed application, opened from the run list.
 *
 * The host marks a review state with this when the loaded run is not the application's latest.
 * The review then shows the run read-only, and the host refuses changes to it, so read-only is
 * enforced rather than only hidden.
 */
export interface EarlierRunView {
  /** The application's latest run, which takes every change. */
  readonly latestRunId: string;
  /**
   * True when the person chose this earlier run's draft for the application: it can then be
   * approved and exported, with the finding decisions approval needs, but not revised.
   */
  readonly chosen?: boolean;
}

/** Why an earlier run refuses a change; the host and the review say the same thing. */
export const earlierRunRefusal = () => t`This is an earlier run. Open the latest run to change it.`;

/** Why the chosen earlier run refuses a change other than approval and export. */
export const chosenRunRefusal = () =>
  t`This earlier run can only be approved and exported. Open the latest run to revise it.`;

/** Whether the earlier-run marker is for the run the person chose. */
export function isChosenEarlierRun(earlierRun: EarlierRunView | null | undefined): boolean {
  return earlierRun?.chosen === true;
}

/**
 * Whether an action may be taken while an earlier run is open. Only actions that change no run
 * pass: the workspace-wide transmission acknowledgement and autopilot setting, and starting a
 * new review, which never targets the run on screen.
 */
export function earlierRunAllowsAction(type: ReviewAction["type"]): boolean {
  return (
    type === "acknowledge-provider-transmission" || type === "set-autopilot" || type === "start"
  );
}

/**
 * Whether an action may be taken on the earlier run the person chose for the application:
 * approval, export and the finding decisions approval needs, besides what any earlier run allows.
 * Revision, edits, resuming and new rounds stay on the latest run.
 */
export function chosenRunAllowsAction(type: ReviewAction["type"]): boolean {
  return (
    earlierRunAllowsAction(type) ||
    type === "approve" ||
    type === "export" ||
    type === "finding-decision" ||
    type === "finding-decisions"
  );
}
