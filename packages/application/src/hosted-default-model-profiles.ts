import type { ModelProfileReferences, StartRunCommand } from "./index.js";
import { formerPresetPairs, listModelProfilePresets } from "./model-profile-catalog.js";
import { defaultModelProfileRegistry, type ModelProfileRegistry } from "./model-profiles.js";
import {
  type ConfiguredModelPair,
  describeModelProfileSelectionMismatch,
} from "./workspace-model-profile-selection.js";

/**
 * The profile pair a hosted run uses when nothing names one: the first preset, Economy first,
 * whose author and critic are the workspace's own models. For a custom pair that no preset holds,
 * such as a Sonnet writer with a Luna reviewer, each side takes the profile the first preset with
 * that model gives it (#4117). Undefined when a model is in no preset, present or former.
 *
 * A hosted workspace keeps only its model ids, so a run that named no profiles reached the
 * provider without one: no thinking effort and the adapter's 4,096-token default output budget,
 * which the Economy writer spends on thinking before it answers (max_tokens on every attempt).
 */
export function presetProfileReferencesFor(
  configured: ConfiguredModelPair,
  registry: ModelProfileRegistry = defaultModelProfileRegistry,
): ModelProfileReferences | undefined {
  const presets = [...listModelProfilePresets(), ...formerPresetPairs];
  const fits = (references: ModelProfileReferences) =>
    describeModelProfileSelectionMismatch(configured, references, registry) === undefined;
  const preset = presets.find(fits);
  if (preset !== undefined) return { author: preset.author, critic: preset.critic };

  const sideOf = (role: "author" | "critic") =>
    presets.find((candidate) => {
      const { id, version } = candidate[role];
      const profile = registry.resolve(id, version, role);
      return (
        profile.provider === configured[role].company && profile.modelId === configured[role].model
      );
    })?.[role];
  const author = sideOf("author");
  const critic = sideOf("critic");
  return author === undefined || critic === undefined ? undefined : { author, critic };
}

/**
 * Gives a new hosted run that names no profiles the preset matching its workspace's models. A run
 * that names its own profiles, or whose application has its own pair, keeps that choice.
 */
export async function withPresetModelProfiles<Command extends StartRunCommand>(
  command: Command,
  readWorkspace: (root: string) => Promise<ConfiguredModelPair>,
  registry: ModelProfileRegistry = defaultModelProfileRegistry,
): Promise<Command> {
  if (command.modelProfiles !== undefined) return command;
  const references = presetProfileReferencesFor(await readWorkspace(command.root), registry);
  return references === undefined ? command : { ...command, modelProfiles: references };
}
