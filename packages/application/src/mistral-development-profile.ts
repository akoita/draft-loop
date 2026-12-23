import type { ModelProfile } from "@draft-loop/domain/model-profile";
import {
  isMistralSupportedModelId,
  mistral5FlashModelId,
  mistral5NanoModelId,
  mistralCompany,
  mistralLarge4ModelId,
} from "@draft-loop/providers/model-identities";

export const mistralAuthorProfileId = "dev-mistral-author" as const;
export const mistralNanoAuthorProfileId = "dev-mistral-nano-author" as const;

export function isMistralModel(company: string, modelId: string): boolean {
  return company === mistralCompany && isMistralSupportedModelId(modelId);
}

/**
 * Immutable profile versions. `dev-mistral-author@1` pins the retired Mistral Large 4 only so that
 * saved runs resume; version 2 is Mistral 5 Flash. Both Mistral 5 models keep their own default
 * reasoning level, high.
 */
const authorProfiles: readonly ModelProfile[] = [
  mistralAuthorProfile(mistralAuthorProfileId, 1, mistralLarge4ModelId, "provider-default", 65536),
  mistralAuthorProfile(mistralAuthorProfileId, 2, mistral5FlashModelId, "high", 256000),
  mistralAuthorProfile(mistralNanoAuthorProfileId, 1, mistral5NanoModelId, "high", 256000),
];

function mistralAuthorProfile(
  id: string,
  version: number,
  modelId: string,
  effort: "provider-default" | "high",
  modelMaxOutputTokens: number,
): ModelProfile {
  return {
    id,
    version,
    provider: mistralCompany,
    modelId,
    tier: "economy",
    roles: ["author"],
    runtime: { effort, maxOutputTokens: 32768, thinking: { mode: "provider-default" } },
    knownLimits: { maxOutputTokens: modelMaxOutputTokens, contextWindowTokens: 1000000 },
  };
}

function detached(profile: ModelProfile): ModelProfile {
  return {
    ...profile,
    roles: [...profile.roles],
    runtime: { ...profile.runtime, thinking: { ...profile.runtime.thinking } },
    knownLimits: { ...profile.knownLimits },
  };
}

/** Whether a profile pins exactly the expected model, controls and limits. */
export function isExactMistralProfile(profile: ModelProfile, expected: ModelProfile): boolean {
  return (
    profile.id === expected.id &&
    profile.version === expected.version &&
    profile.provider === expected.provider &&
    profile.modelId === expected.modelId &&
    profile.tier === expected.tier &&
    profile.roles.length === 1 &&
    profile.roles[0] === "author" &&
    profile.runtime.effort === expected.runtime.effort &&
    profile.runtime.maxOutputTokens === expected.runtime.maxOutputTokens &&
    profile.runtime.thinking.mode === expected.runtime.thinking.mode &&
    profile.knownLimits.maxOutputTokens === expected.knownLimits.maxOutputTokens &&
    profile.knownLimits.contextWindowTokens === expected.knownLimits.contextWindowTokens
  );
}

/** A detached, opt-in development author profile for one supported Mistral model. */
export function createMistralAuthorProfile(modelId: string = mistral5FlashModelId): ModelProfile {
  const profile = authorProfiles.find((candidate) => candidate.modelId === modelId);
  if (profile === undefined) throw new Error("The Mistral model has no development profile.");
  return detached(profile);
}

export function isMistralAuthorProfile(profile: ModelProfile | undefined): profile is ModelProfile {
  if (profile === undefined) return false;
  return authorProfiles.some((expected) => isExactMistralProfile(profile, expected));
}
