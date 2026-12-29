import type { ModelCompany, ModelSelection } from "@draft-loop/domain";
import type { ModelProfileEffort } from "@draft-loop/domain/model-profile";
import { modelSelectionSchema } from "@draft-loop/schemas";

export type AnthropicProfileThinking =
  | { readonly type: "disabled" }
  | { readonly type: "between_tools" }
  | { readonly type: "enabled"; readonly budget_tokens: number };

export type ProfileRuntimeControls =
  | {
      readonly provider: "anthropic";
      readonly maxOutputTokens: number;
      readonly effort?: Exclude<ModelProfileEffort, "provider-default">;
      readonly thinking?: AnthropicProfileThinking;
    }
  | {
      readonly provider: "openai";
      readonly maxOutputTokens: number;
      readonly reasoning?: {
        readonly effort: Exclude<ModelProfileEffort, "provider-default">;
      };
    };

/** The least effort one call of a run may ask for. */
export type CallEffort = Extract<ModelProfileEffort, "low" | "medium" | "high">;

const effortOrder: readonly ModelProfileEffort[] = ["low", "medium", "high"];

/** The profile's effort, raised to what the call needs; a level above those three stays. */
function atLeast(effort: ModelProfileEffort, minimum: CallEffort | undefined): ModelProfileEffort {
  if (minimum === undefined) return effort;
  const own = effortOrder.indexOf(effort);
  const belowMinimum =
    effort === "provider-default" || (own !== -1 && own < effortOrder.indexOf(minimum));
  return belowMinimum ? minimum : effort;
}

type InvalidRequestFactory = () => Error;

/**
 * Claude models whose thinking is always on: they refuse `{ type: "disabled" }` and every
 * thinking budget with a 400 at any effort level, so the least thinking they take is low effort.
 */
const alwaysThinkingAnthropicModels: ReadonlySet<string> = new Set([
  "claude-opus-5-5",
  "claude-opus-5-6",
  "claude-sonnet-5-6",
  "claude-fable-5",
  "claude-fable-5-1",
  "claude-fable-5-2",
]);

/**
 * How to turn thinking off on an Anthropic model, or undefined when the model cannot: then the
 * request sends no thinking field and low effort. Claude Sonnet 5.5 refuses
 * `{ type: "disabled" }` with a 400 and takes `{ type: "between_tools" }` instead; the other
 * models this service calls (Haiku 5.5, Sonnet 5) accept `disabled`.
 */
export function anthropicThinkingOff(modelId: string): AnthropicProfileThinking | undefined {
  if (alwaysThinkingAnthropicModels.has(modelId)) return undefined;
  return modelId === "claude-sonnet-5-5" ? { type: "between_tools" } : { type: "disabled" };
}

/**
 * Translate a validated selection snapshot into provider request controls.
 * With two legacy selections this returns undefined so callers retain the
 * existing request path unchanged.
 */
export function resolveProfileRuntimeControls(
  provider: ModelCompany,
  configuredSelection: ModelSelection,
  requestedSelection: ModelSelection,
  requestedMaxOutputTokens: number | undefined,
  invalidRequest: InvalidRequestFactory,
  minimumEffort?: CallEffort,
): ProfileRuntimeControls | undefined {
  const configuredHasProfile = configuredSelection.profile !== undefined;
  const requestHasProfile = requestedSelection.profile !== undefined;
  if (!configuredHasProfile && !requestHasProfile) return undefined;

  const fail = (): never => {
    throw invalidRequest();
  };
  if (!configuredHasProfile || !requestHasProfile) return fail();

  const configured = modelSelectionSchema.safeParse(configuredSelection);
  const requested = modelSelectionSchema.safeParse(requestedSelection);
  if (!configured.success || !requested.success) return fail();
  if (
    configured.data.company !== provider ||
    requested.data.company !== provider ||
    JSON.stringify(configured.data.profile) !== JSON.stringify(requested.data.profile)
  ) {
    return fail();
  }

  const profile = requested.data.profile;
  if (profile === undefined) return fail();
  // A call that asks for more thought than the profile gives also names the room it needs.
  const raised = minimumEffort !== undefined && requestedMaxOutputTokens !== undefined;
  if (
    requestedMaxOutputTokens !== undefined &&
    (raised
      ? requestedMaxOutputTokens > profile.knownLimits.maxOutputTokens
      : requestedMaxOutputTokens !== profile.runtime.maxOutputTokens)
  ) {
    return fail();
  }
  const maxOutputTokens = Math.max(
    profile.runtime.maxOutputTokens,
    raised ? requestedMaxOutputTokens : 0,
  );
  const profileEffort = atLeast(profile.runtime.effort, minimumEffort);

  if (provider === "anthropic") {
    let effort = profileEffort;
    let thinking: AnthropicProfileThinking | undefined;

    if (profile.runtime.thinking.mode === "disabled") {
      thinking = anthropicThinkingOff(requested.data.modelId);
      // A model that always thinks gets the least thinking it takes: low effort.
      if (thinking === undefined) effort = "low";
    } else if (profile.runtime.thinking.mode === "budgeted") {
      const budgetTokens = profile.runtime.thinking.maxTokens;
      if (budgetTokens < 1024 || budgetTokens >= profile.runtime.maxOutputTokens) return fail();
      thinking = { type: "enabled", budget_tokens: budgetTokens };
    }

    return {
      provider: "anthropic",
      maxOutputTokens,
      ...(effort === "provider-default" ? {} : { effort }),
      ...(thinking === undefined ? {} : { thinking }),
    };
  }

  if (provider === "openai") {
    if (profile.runtime.thinking.mode !== "provider-default") return fail();
    const effort = profileEffort;
    return {
      provider: "openai",
      maxOutputTokens,
      ...(effort === "provider-default" ? {} : { reasoning: { effort } }),
    };
  }

  return fail();
}
