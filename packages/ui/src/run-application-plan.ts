import { t } from "@lingui/core/macro";
/**
 * The application plan a run made before drafting, as Run details shows it (#1304): the job's
 * central themes, what the CV leads with, what is cut, and the themes the evidence does not
 * support. The host reads the run's recorded `run.application-plan` event and resolves requirement
 * ids to their text, so only short user-visible text and counts cross the bridge, never evidence
 * ids. Runs that did not plan keep Run details exactly as before.
 */

export const applicationPlanReviewStates = ["accepted", "revised", "pending"] as const;
export type ApplicationPlanReviewState = (typeof applicationPlanReviewStates)[number];
export const applicationPlanCutActions = ["drop", "compress"] as const;

export interface ApplicationPlanThemeView {
  readonly title: string;
  readonly rationale: string;
  /** The text of the job requirements the theme answers. */
  readonly requirements: readonly string[];
  /** How many approved accomplishments prove the theme; zero for a gap. */
  readonly proofCount: number;
  /** True when no approved evidence supports the theme: told to the candidate, never claimed. */
  readonly gap: boolean;
}

export interface ApplicationPlanCutView {
  readonly action: (typeof applicationPlanCutActions)[number];
  readonly target: string;
  readonly reason: string;
}

export interface RunApplicationPlanView {
  /** The central themes, most important first. */
  readonly themes: readonly ApplicationPlanThemeView[];
  readonly summaryAngle: string;
  readonly coreAreas: readonly string[];
  readonly cuts: readonly ApplicationPlanCutView[];
  /** Whether the critic accepted the plan, the author revised it once, or no review is in yet. */
  readonly review: ApplicationPlanReviewState;
  /** The critic's review points, when it asked for changes. */
  readonly reviewPoints: readonly string[];
}

/** What Run details shows: the supported themes, the lead, the cuts, and the gaps. */
export interface RunApplicationPlanDisplay {
  readonly themes: readonly ApplicationPlanThemeView[];
  readonly gaps: readonly ApplicationPlanThemeView[];
  readonly summaryAngle: string;
  readonly coreAreas: readonly string[];
  readonly cuts: readonly ApplicationPlanCutView[];
  readonly reviewNote: string;
  readonly reviewPoints: readonly string[];
}

const reviewNotes = (): Readonly<Record<ApplicationPlanReviewState, string>> => ({
  accepted: t`The critic accepted this plan before drafting.`,
  revised: t`The critic asked for changes and the author revised the plan once.`,
  pending: t`The critic had not reviewed this plan when the run stopped.`,
});

/** `undefined` hides the section. */
export function runApplicationPlanDisplay(
  plan: RunApplicationPlanView | null | undefined,
): RunApplicationPlanDisplay | undefined {
  if (plan === undefined || plan === null) return undefined;
  return {
    themes: plan.themes.filter(({ gap }) => !gap),
    gaps: plan.themes.filter(({ gap }) => gap),
    summaryAngle: plan.summaryAngle,
    coreAreas: plan.coreAreas,
    cuts: plan.cuts,
    reviewNote: reviewNotes()[plan.review],
    reviewPoints: plan.reviewPoints,
  };
}
