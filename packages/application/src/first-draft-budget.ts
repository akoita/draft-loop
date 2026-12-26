import { CallCostBudgetError } from "@draft-loop/orchestrator";
import type { JsonObject, ModelRequest } from "@draft-loop/providers";
import { worstCallCostUsd } from "./call-cost-guard.js";
import { catalogModelPricing } from "./provider-model-pricing.js";

/** More characters per token than career evidence averages, so this estimate leans low. */
const leanCharactersPerToken = 4;

/** What reading a request's prompt once costs at the model's input rate; no output counted. */
function promptReadUsd(request: ModelRequest<JsonObject>): number | undefined {
  const pricing = catalogModelPricing(request.model);
  if (pricing === undefined) return undefined;
  const characters = request.systemPrompt.length + JSON.stringify(request.input).length;
  return ((characters / leanCharactersPerToken) * pricing.inputUsdPerMillionTokens) / 1_000_000;
}

/**
 * The least a run must be able to spend to reach its first draft (#4121): reading the evidence for
 * the plan and for its review, then the room the cost guard asks before it sends the draft. The
 * draft shares the plan call's cached prompt and output budget, so the plan request prices it.
 * Undefined when a model has no catalog price.
 */
export function firstDraftFloorUsd(
  planRequest: ModelRequest<JsonObject>,
  reviewRequest: ModelRequest<JsonObject>,
): number | undefined {
  const plan = promptReadUsd(planRequest);
  const review = promptReadUsd(reviewRequest);
  const draft = worstCallCostUsd(planRequest);
  return plan === undefined || review === undefined || draft === undefined
    ? undefined
    : plan + review + draft;
}

/** Stops a run before its first paid call when its limit cannot reach a first draft. */
export function assertFirstDraftAffordable(
  planRequest: ModelRequest<JsonObject>,
  reviewRequest: ModelRequest<JsonObject>,
  remainingCostUsd: number,
): void {
  const floor = firstDraftFloorUsd(planRequest, reviewRequest);
  if (floor !== undefined && floor > remainingCostUsd) {
    throw new CallCostBudgetError(floor, remainingCostUsd, "a plan and a first draft");
  }
}
