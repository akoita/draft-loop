import type { AgentRole } from "@draft-loop/domain";
import type { ModelProfile } from "@draft-loop/domain/model-profile";
import {
  mistral5FlashModelId,
  mistral5NanoModelId,
  mistralLarge4ModelId,
} from "@draft-loop/providers/model-identities";
import { modelProfileSchema } from "@draft-loop/schemas/model-profile";
import { createGoogleGemini4AuthorProfiles } from "./gemini-4-profiles.js";
import { createGoogleGeminiAuthorProfile } from "./gemini-development-profile.js";
import { createDeepInfraGLMAuthorProfile } from "./glm-development-profile.js";
import { createMistralAuthorProfile } from "./mistral-development-profile.js";

export type ModelProfileRegistryErrorCode =
  | "invalid-profile"
  | "duplicate-profile"
  | "not-found"
  | "unsupported-role";

export class ModelProfileRegistryError extends Error {
  constructor(readonly code: ModelProfileRegistryErrorCode) {
    const messageByCode: Record<ModelProfileRegistryErrorCode, string> = {
      "invalid-profile": "Model profile data is invalid.",
      "duplicate-profile": "A model profile identity is duplicated.",
      "not-found": "The requested model profile version was not found.",
      "unsupported-role": "The requested model profile does not support that role.",
    };
    super(messageByCode[code]);
    this.name = "ModelProfileRegistryError";
  }
}

export interface ModelProfileRegistry {
  /** Resolves an exact profile ID and version for a supported role. */
  resolve(profileId: string, version: number, role: AgentRole): ModelProfile;
  /** Returns detached snapshots of all registered profiles in insertion order. */
  list(): ModelProfile[];
}

function copyModelProfile(profile: ModelProfile): ModelProfile {
  const thinking =
    profile.runtime.thinking.mode === "budgeted"
      ? { mode: "budgeted" as const, maxTokens: profile.runtime.thinking.maxTokens }
      : { mode: profile.runtime.thinking.mode };

  return {
    id: profile.id,
    version: profile.version,
    provider: profile.provider,
    modelId: profile.modelId,
    tier: profile.tier,
    roles: [...profile.roles],
    runtime: {
      effort: profile.runtime.effort,
      maxOutputTokens: profile.runtime.maxOutputTokens,
      thinking,
    },
    knownLimits: {
      maxOutputTokens: profile.knownLimits.maxOutputTokens,
      ...(profile.knownLimits.contextWindowTokens === undefined
        ? {}
        : { contextWindowTokens: profile.knownLimits.contextWindowTokens }),
    },
  };
}

const knownRoles = new Set<AgentRole>(["author", "critic"]);

export function createModelProfileRegistry(
  profiles: readonly ModelProfile[],
): ModelProfileRegistry {
  if (!Array.isArray(profiles)) {
    throw new ModelProfileRegistryError("invalid-profile");
  }

  const versionsById = new Map<string, Map<number, ModelProfile>>();
  const insertionOrder: ModelProfile[] = [];

  for (const candidate of profiles) {
    const parsed = modelProfileSchema.safeParse(candidate);
    if (!parsed.success) {
      throw new ModelProfileRegistryError("invalid-profile");
    }

    const snapshot = copyModelProfile(parsed.data);
    let versions = versionsById.get(snapshot.id);
    if (versions === undefined) {
      versions = new Map<number, ModelProfile>();
      versionsById.set(snapshot.id, versions);
    }
    if (versions.has(snapshot.version)) {
      throw new ModelProfileRegistryError("duplicate-profile");
    }

    versions.set(snapshot.version, snapshot);
    insertionOrder.push(snapshot);
  }

  return Object.freeze({
    resolve(profileId: string, version: number, role: AgentRole): ModelProfile {
      if (typeof role !== "string" || !knownRoles.has(role as AgentRole)) {
        throw new ModelProfileRegistryError("unsupported-role");
      }

      if (typeof profileId !== "string" || !Number.isSafeInteger(version) || version <= 0) {
        throw new ModelProfileRegistryError("not-found");
      }

      const profile = versionsById.get(profileId)?.get(version);
      if (profile === undefined) {
        throw new ModelProfileRegistryError("not-found");
      }
      if (!profile.roles.includes(role)) {
        throw new ModelProfileRegistryError("unsupported-role");
      }

      return copyModelProfile(profile);
    },
    list(): ModelProfile[] {
      return insertionOrder.map(copyModelProfile);
    },
  });
}

export const defaultModelProfileRegistry = createModelProfileRegistry([
  {
    id: "legacy-anthropic-author",
    version: 1,
    provider: "anthropic",
    modelId: "claude-sonnet-4-5",
    tier: "economy",
    roles: ["author"],
    runtime: {
      effort: "provider-default",
      maxOutputTokens: 32768,
      thinking: { mode: "budgeted", maxTokens: 16384 },
    },
    knownLimits: { maxOutputTokens: 64000, contextWindowTokens: 200000 },
  },
  {
    id: "legacy-openai-critic",
    version: 1,
    provider: "openai",
    modelId: "gpt-5.6-luna",
    tier: "economy",
    roles: ["critic"],
    runtime: {
      effort: "provider-default",
      maxOutputTokens: 16384,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1050000 },
  },
  {
    id: "standard-anthropic-author",
    version: 1,
    provider: "anthropic",
    modelId: "claude-opus-5-5",
    tier: "standard",
    roles: ["author"],
    runtime: {
      effort: "medium",
      maxOutputTokens: 32768,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  {
    id: "standard-openai-critic",
    version: 1,
    provider: "openai",
    modelId: "gpt-6-sol",
    tier: "standard",
    roles: ["critic"],
    runtime: {
      effort: "low",
      maxOutputTokens: 16384,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1050000 },
  },
  {
    id: "premium-anthropic-author",
    version: 1,
    provider: "anthropic",
    modelId: "claude-fable-5-1",
    tier: "premium",
    roles: ["author"],
    runtime: {
      effort: "high",
      maxOutputTokens: 32768,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  {
    id: "premium-openai-critic",
    version: 1,
    provider: "openai",
    modelId: "gpt-6-astra",
    tier: "premium",
    roles: ["critic"],
    runtime: {
      effort: "medium",
      maxOutputTokens: 16384,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1050000 },
  },
  {
    id: "economy-openai-critic",
    version: 1,
    provider: "openai",
    modelId: "gpt-6-luna",
    tier: "economy",
    roles: ["critic"],
    runtime: {
      effort: "low",
      maxOutputTokens: 16384,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1050000 },
  },
  {
    id: "economy-anthropic-author",
    version: 1,
    provider: "anthropic",
    modelId: "claude-sonnet-5-5",
    tier: "economy",
    roles: ["author"],
    runtime: {
      effort: "medium",
      maxOutputTokens: 32768,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  {
    id: "economy-anthropic-author",
    version: 2,
    provider: "anthropic",
    modelId: "claude-haiku-5-5",
    tier: "economy",
    roles: ["author"],
    runtime: {
      effort: "medium",
      maxOutputTokens: 32768,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  {
    id: "standard-openai-critic",
    version: 2,
    provider: "openai",
    modelId: "gpt-6.1-sol",
    tier: "standard",
    roles: ["critic"],
    runtime: {
      effort: "low",
      maxOutputTokens: 16384,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1050000 },
  },
  {
    id: "balanced-openai-critic",
    version: 1,
    provider: "openai",
    modelId: "gpt-6.1-terra",
    // The tier plans are limited by: a plan that allows only the economy tier runs the Balanced
    // pair (#4117). A recorded run keeps the tier it was saved with.
    tier: "economy",
    roles: ["critic"],
    runtime: {
      effort: "low",
      maxOutputTokens: 16384,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1050000 },
  },
  createDeepInfraGLMAuthorProfile(),
  createGoogleGeminiAuthorProfile(1),
  createGoogleGeminiAuthorProfile(2),
  createMistralAuthorProfile(mistralLarge4ModelId),
  // Version 2 gives the draft room to finish: 4 of 7 Opus draft calls on a 2026-10-29 re-score
  // stopped at version 1's 32,768-token cap, thinking included (#1966).
  {
    id: "standard-anthropic-author",
    version: 2,
    provider: "anthropic",
    modelId: "claude-opus-5-5",
    tier: "standard",
    roles: ["author"],
    runtime: {
      effort: "medium",
      maxOutputTokens: 64000,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  // Claude reviewers for the Anthropic-only presets, chosen 2026-10-30 when no OpenAI budget was
  // available. Each preset pairs a different Claude model on each side, so the lineages differ.
  {
    id: "balanced-anthropic-critic",
    version: 1,
    provider: "anthropic",
    modelId: "claude-sonnet-5-5",
    tier: "standard",
    roles: ["critic"],
    runtime: {
      effort: "low",
      maxOutputTokens: 32768,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  {
    id: "standard-anthropic-critic",
    version: 1,
    provider: "anthropic",
    modelId: "claude-opus-5-5",
    tier: "standard",
    roles: ["critic"],
    runtime: {
      effort: "low",
      maxOutputTokens: 32768,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  ...createGoogleGemini4AuthorProfiles(),
  // Sonnet 5.5 spends more of its output on thinking than its 32,768-token budget left for a
  // long draft, and the writer call then stopped at max_tokens. Version 3 doubles the budget.
  {
    id: "economy-anthropic-author",
    version: 3,
    provider: "anthropic",
    modelId: "claude-sonnet-5-5",
    tier: "economy",
    roles: ["author"],
    runtime: {
      effort: "medium",
      maxOutputTokens: 64000,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  // Haiku 5.5 hit the same wall on prod: its thinking used the 32,768-token budget and the
  // writer call stopped at max_tokens on every attempt. Version 4 doubles the budget, as
  // version 3 did for Sonnet 5.5.
  {
    id: "economy-anthropic-author",
    version: 4,
    provider: "anthropic",
    modelId: "claude-haiku-5-5",
    tier: "economy",
    roles: ["author"],
    runtime: {
      effort: "medium",
      maxOutputTokens: 64000,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  // Version 4 still stopped at max_tokens on prod after the longer-CV writer (cli-author-v19):
  // at medium effort Haiku 5.5's adaptive thinking used most of the 64,000 tokens on every
  // attempt. Haiku 5.5 rejects a fixed thinking budget, so version 5 lowers the default effort to
  // low; a person can still raise it per role.
  {
    id: "economy-anthropic-author",
    version: 5,
    provider: "anthropic",
    modelId: "claude-haiku-5-5",
    tier: "economy",
    roles: ["author"],
    runtime: {
      effort: "low",
      maxOutputTokens: 64000,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  // From 11 December 2026 Sonnet 5.5 at medium effort wrote a first draft a third as long as
  // before from the same input (4,000 to 7,000 output tokens against 18,000 to 52,000), and the
  // draft left out most selected accomplishments. At high effort the same review wrote the full
  // draft again (#3830). Version 6 is version 3 at high effort.
  {
    id: "economy-anthropic-author",
    version: 6,
    provider: "anthropic",
    modelId: "claude-sonnet-5-5",
    tier: "economy",
    roles: ["author"],
    runtime: {
      effort: "high",
      maxOutputTokens: 64000,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  createMistralAuthorProfile(mistral5FlashModelId),
  createMistralAuthorProfile(mistral5NanoModelId),
  // Claude Sonnet 5.6, Claude Opus 5.6 and GPT-6.2 Sol, each with the settings of the profile it
  // replaces in the presets, so only the model changes.
  {
    id: "economy-anthropic-author",
    version: 7,
    provider: "anthropic",
    modelId: "claude-sonnet-5-6",
    tier: "economy",
    roles: ["author"],
    runtime: {
      effort: "high",
      maxOutputTokens: 64000,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  {
    id: "standard-anthropic-author",
    version: 3,
    provider: "anthropic",
    modelId: "claude-opus-5-6",
    tier: "standard",
    roles: ["author"],
    runtime: {
      effort: "medium",
      maxOutputTokens: 64000,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  {
    id: "balanced-anthropic-critic",
    version: 2,
    provider: "anthropic",
    modelId: "claude-sonnet-5-6",
    tier: "standard",
    roles: ["critic"],
    runtime: {
      effort: "low",
      maxOutputTokens: 32768,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  {
    id: "standard-anthropic-critic",
    version: 2,
    provider: "anthropic",
    modelId: "claude-opus-5-6",
    tier: "standard",
    roles: ["critic"],
    runtime: {
      effort: "low",
      maxOutputTokens: 32768,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1000000 },
  },
  {
    id: "standard-openai-critic",
    version: 3,
    provider: "openai",
    modelId: "gpt-6.2-sol",
    tier: "standard",
    roles: ["critic"],
    runtime: {
      effort: "low",
      maxOutputTokens: 16384,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1050000 },
  },
  // GPT-6.3 Astra reviews the High standard preset (owner's choice, 2026-12-29).
  {
    id: "premium-openai-critic",
    version: 2,
    provider: "openai",
    modelId: "gpt-6.3-astra",
    tier: "premium",
    roles: ["critic"],
    runtime: {
      effort: "medium",
      maxOutputTokens: 16384,
      thinking: { mode: "provider-default" },
    },
    knownLimits: { maxOutputTokens: 128000, contextWindowTokens: 1050000 },
  },
]);
