import type { AgentRole, ModelCompany } from "./index.js";

export const modelProfileTiers = ["premium", "standard", "economy"] as const;
export type ModelProfileTier = (typeof modelProfileTiers)[number];

export const modelProfileEfforts = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "provider-default",
] as const;
export type ModelProfileEffort = (typeof modelProfileEfforts)[number];

/** The reasoning levels a person may choose; `provider-default` stays a profile-only setting. */
export const choosableModelProfileEfforts = ["low", "medium", "high", "xhigh", "max"] as const;
export type ChoosableModelProfileEffort = (typeof choosableModelProfileEfforts)[number];

export function isChoosableModelProfileEffort(
  value: unknown,
): value is ChoosableModelProfileEffort {
  return (
    typeof value === "string" && (choosableModelProfileEfforts as readonly string[]).includes(value)
  );
}

export const modelProfileThinkingModes = ["provider-default", "disabled", "budgeted"] as const;
export type ModelProfileThinkingMode = (typeof modelProfileThinkingModes)[number];

export interface ProviderDefaultThinking {
  readonly mode: Extract<ModelProfileThinkingMode, "provider-default">;
}

export interface DisabledThinking {
  readonly mode: Extract<ModelProfileThinkingMode, "disabled">;
}

export interface BudgetedThinking {
  readonly mode: Extract<ModelProfileThinkingMode, "budgeted">;
  readonly maxTokens: number;
}

export type ModelProfileThinking = ProviderDefaultThinking | DisabledThinking | BudgetedThinking;

export interface ModelProfileRuntime {
  /** `provider-default` omits an effort override and makes no numeric or capability claim. */
  readonly effort: ModelProfileEffort;
  readonly maxOutputTokens: number;
  readonly thinking: ModelProfileThinking;
}

export interface ModelProfileKnownLimits {
  readonly maxOutputTokens: number;
  readonly contextWindowTokens?: number | undefined;
}

/** A versioned description of a provider model and its declared runtime limits. */
export interface ModelProfile {
  readonly id: string;
  readonly version: number;
  readonly provider: ModelCompany;
  readonly modelId: string;
  readonly tier: ModelProfileTier;
  readonly roles: readonly AgentRole[];
  readonly runtime: ModelProfileRuntime;
  readonly knownLimits: ModelProfileKnownLimits;
}
