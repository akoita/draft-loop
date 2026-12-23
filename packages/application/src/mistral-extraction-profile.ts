import type { ModelProfile } from "@draft-loop/domain/model-profile";
import {
  createMistralAuthorProfile,
  isExactMistralProfile,
  isMistralModel,
} from "./mistral-development-profile.js";

export const mistralExtractionProfileId = "dev-mistral-extraction" as const;

/**
 * A detached profile for canonical extraction at low reasoning, the least these models accept:
 * high reasoning spends minutes on discarded text. Version 3 separates these outputs from
 * version 2, which disabled reasoning, for incremental reuse.
 */
export function createMistralExtractionProfile(modelId?: string): ModelProfile {
  const authorProfile = createMistralAuthorProfile(modelId);
  return {
    ...authorProfile,
    id: mistralExtractionProfileId,
    version: 3,
    runtime: { ...authorProfile.runtime, effort: "low" },
  };
}

export function isMistralExtractionProfile(
  profile: ModelProfile | undefined,
): profile is ModelProfile {
  if (profile === undefined || !isMistralModel(profile.provider, profile.modelId)) return false;
  return isExactMistralProfile(profile, createMistralExtractionProfile(profile.modelId));
}
