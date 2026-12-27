import type { ApplicationPlan } from "@draft-loop/schemas/application-plan";

import type { CriticCoverageJudgementParts } from "./critic-critique-contract.js";
import { withPlanThemeSource } from "./critic-emphasis.js";

/**
 * Give the critic the run's reviewed application plan as the theme source of its emphasis review
 * (#1304). A run without a plan is returned untouched.
 */
export function withApplicationPlan(
  parts: CriticCoverageJudgementParts,
  plan: ApplicationPlan | undefined,
): CriticCoverageJudgementParts {
  if (plan === undefined) return parts;
  return {
    ...parts,
    systemPrompt: (prompt) => withPlanThemeSource(parts.systemPrompt(prompt)),
    input: { ...parts.input, applicationPlan: plan },
  };
}
