import { t } from "@lingui/core/macro";

import type { ReviewScreenState } from "./model.js";
import { modelDisplayName } from "./model-profile-presentation.js";

export type WritingStepState = "done" | "current" | "next";

export interface WritingStep {
  readonly id: "job" | "draft" | "check" | "improve" | "turn";
  readonly title: string;
  readonly state: WritingStepState;
  /** Who is at work on the current step, in words. */
  readonly detail?: string;
}

/**
 * The steps between "Write my CV" and the person's turn, from what the run reports: its state and
 * whether a draft exists. Null when no model is at work, such as a paused or failed run. No step
 * claims a share of the work done, since the service does not report one.
 */
export function writingSteps(
  state: Pick<ReviewScreenState, "state" | "round" | "providerTransmissionPreflight"> & {
    readonly execution: Pick<ReviewScreenState["execution"], "status">;
    readonly artifact: Pick<ReviewScreenState["artifact"], "version">;
  },
): readonly WritingStep[] | null {
  if (state.execution.status !== "running") return null;
  const writer = modelDisplayName(state.providerTransmissionPreflight.author.model);
  const reviewer = modelDisplayName(state.providerTransmissionPreflight.critic.model);
  const improving = state.state === "revising" || (state.state === "drafting" && state.round > 1);
  const checking = state.state === "reviewing";
  if (!improving && !checking && state.state !== "drafting") return null;
  const later = improving || state.round > 1;
  const steps: WritingStep[] = [
    { id: "job", title: t`Read the job and your profile`, state: "done" },
    improving || checking
      ? { id: "draft", title: t`Write the draft`, state: "done" }
      : {
          id: "draft",
          title: t`Write the draft`,
          state: "current",
          detail: t`${writer} is writing`,
        },
  ];
  if (later) {
    steps.push(
      improving
        ? {
            id: "improve",
            title: t`Improve the draft`,
            state: "current",
            detail: t`${writer} is writing`,
          }
        : { id: "improve", title: t`Improve the draft`, state: "done" },
    );
  }
  steps.push(
    {
      id: "check",
      title: t`Check every line against your documents`,
      ...(checking
        ? { state: "current" as const, detail: t`${reviewer} is checking` }
        : { state: "next" as const }),
    },
    { id: "turn", title: t`Your turn`, state: "next" },
  );
  return steps;
}
