import { getModelProfilePreset } from "./model-profile-catalog.js";
import { defaultModelProfileRegistry, type ModelProfileRegistry } from "./model-profiles.js";

/**
 * The pair a new workspace gets when no model is chosen: the economy preset. The built-in
 * workspace defaults in `local.ts` and the `init` option defaults spell the same ids out, and a
 * test keeps them equal to this preset so the three cannot drift apart.
 */
const defaultPresetId = "economy";

export interface DefaultModelPair {
  readonly author: { readonly company: string; readonly model: string };
  readonly critic: { readonly company: string; readonly model: string };
}

/** The author and critic company and model of the economy preset, read from the profile registry. */
export function economyDefaultModelPair(
  registry: ModelProfileRegistry = defaultModelProfileRegistry,
): DefaultModelPair {
  const preset = getModelProfilePreset(defaultPresetId);
  const author = registry.resolve(preset.author.id, preset.author.version, "author");
  const critic = registry.resolve(preset.critic.id, preset.critic.version, "critic");
  return {
    author: { company: author.provider, model: author.modelId },
    critic: { company: critic.provider, model: critic.modelId },
  };
}
