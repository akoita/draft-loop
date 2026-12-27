import type { ModelProfileReference, ModelProfileReferences } from "./index.js";
import { applyModelProfileEffort } from "./model-profile-efforts.js";
import { defaultModelProfileRegistry, type ModelProfileRegistry } from "./model-profiles.js";

/** The configured models of a workspace that a saved pair must still match. */
export interface ConfiguredModelPair {
  readonly author: { readonly company: string; readonly model: string };
  readonly critic: { readonly company: string; readonly model: string };
}

/**
 * Why a pair no longer fits the workspace, or undefined when it does. A pair fits when both
 * profiles are registered for their roles, name the company and model the workspace configures,
 * and allow any reasoning level the pair chooses.
 */
export function describeModelProfileSelectionMismatch(
  configured: ConfiguredModelPair,
  references: ModelProfileReferences,
  registry: ModelProfileRegistry = defaultModelProfileRegistry,
): string | undefined {
  for (const role of ["author", "critic"] as const) {
    const reference = references[role];
    let profile: ReturnType<ModelProfileRegistry["resolve"]>;
    try {
      profile = registry.resolve(reference.id, reference.version, role);
    } catch {
      return `the ${role} profile ${reference.id}@${reference.version} is not a registered ${role} profile`;
    }
    const model = configured[role];
    if (profile.provider !== model.company || profile.modelId !== model.model) {
      return `the ${role} profile ${reference.id}@${reference.version} is for ${profile.provider}/${profile.modelId} but the workspace ${role} is ${model.company}/${model.model}`;
    }
    if (applyModelProfileEffort(profile, reference.effort) === undefined) {
      return `the ${role} profile ${reference.id}@${reference.version} does not allow the reasoning level ${String(reference.effort)}`;
    }
  }
  return undefined;
}

function referenceText(reference: ModelProfileReference): string {
  const level = reference.effort === undefined ? "" : ` (${reference.effort})`;
  return `${reference.id}@${reference.version}${level}`;
}

/** Exact `author …; critic …` text for status lines. */
export function describeModelProfileReferences(references: ModelProfileReferences): string {
  return `author ${referenceText(references.author)}; critic ${referenceText(references.critic)}`;
}
