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

type InvalidRequestFactory = () => Error;

/**
 * Claude models whose thinking is always on: they refuse `{ type: "disabled" }` and every
 * thinking budget with a 400 at any effort level, so the least thinking they take is low effort.
 */
const alwaysThinkingAnthropicModels: ReadonlySet<string> = new Set([
  "claude-opus-5-5",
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
  if (
    requestedMaxOutputTokens !== undefined &&
    requestedMaxOutputTokens !== profile.runtime.maxOutputTokens
  ) {
    return fail();
  }

  if (provider === "anthropic") {
    let effort = profile.runtime.effort;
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
      maxOutputTokens: profile.runtime.maxOutputTokens,
      ...(effort === "provider-default" ? {} : { effort }),
      ...(thinking === undefined ? {} : { thinking }),
    };
  }

  if (provider === "openai") {
    if (profile.runtime.thinking.mode !== "provider-default") return fail();
    const effort = profile.runtime.effort;
    return {
      provider: "openai",
      maxOutputTokens: profile.runtime.maxOutputTokens,
      ...(effort === "provider-default" ? {} : { reasoning: { effort } }),
    };
  }

  return fail();
}
