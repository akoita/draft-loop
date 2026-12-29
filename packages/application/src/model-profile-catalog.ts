import { isContentRetainedModel } from "@draft-loop/domain/content-retained-models";
import type { ModelProfile } from "@draft-loop/domain/model-profile";
import { allowedModelProfileEfforts, modelProfileEffortSource } from "./model-profile-efforts.js";
import { defaultModelProfileRegistry } from "./model-profiles.js";
import { isTestingOnlyModel } from "./testing-only-models.js";

export {
  allowedModelProfileEfforts,
  applyModelProfileEffort,
  type ChoosableModelProfileEffort,
  choosableModelProfileEfforts,
  isChoosableModelProfileEffort,
} from "./model-profile-efforts.js";
export { isTestingOnlyModel } from "./testing-only-models.js";

export interface ModelProfileCatalogPricing {
  readonly inputUsdPerMillion: number;
  readonly outputUsdPerMillion: number;
  /** A prompt-cache read, where the provider prices it. */
  readonly cacheReadUsdPerMillion?: number;
  /** A one-hour prompt-cache write, the only lifetime Redakloop asks for. */
  readonly cacheWriteUsdPerMillion?: number;
  readonly maxInputTokens: number;
  readonly scope: "standard-uncached-text-api";
}

export interface ModelProfileCatalogEntry {
  readonly profile: ModelProfile;
  readonly reviewedAt: string;
  readonly sources: readonly string[];
  readonly qualityStatus: "unvalidated";
  readonly availabilityStatus: "not-checked";
  readonly apiPricing: ModelProfileCatalogPricing;
  /** Reasoning levels a run may choose for this profile; the profile's own level is the default. */
  readonly effortLevels: readonly ModelProfile["runtime"]["effort"][];
}

export type ModelProfilePresetId =
  | "economy"
  | "balanced"
  | "standard"
  | "standard-opus-5-6"
  | "high-standard"
  | "balanced-anthropic"
  | "balanced-anthropic-opus-5-6"
  | "standard-anthropic"
  | "standard-anthropic-opus-5-6"
  | "balanced-google"
  | "standard-google"
  | "development-glm"
  | "development-gemini"
  | "development-mistral"
  | "development-mistral-nano";

export interface ModelProfilePreset {
  readonly id: ModelProfilePresetId;
  readonly label: string;
  readonly tier: ModelProfile["tier"];
  readonly author: { readonly id: string; readonly version: number };
  readonly critic: { readonly id: string; readonly version: number };
  /** The preset this one stands in for, under the same name, where its models are offered. */
  readonly replaces?: ModelProfilePresetId;
}

export type ModelProfileCatalogErrorCode = "missing-metadata" | "unknown-preset";

export class ModelProfileCatalogError extends Error {
  constructor(readonly code: ModelProfileCatalogErrorCode) {
    const message =
      code === "missing-metadata"
        ? "A registered model profile is missing catalog metadata."
        : "The requested model profile preset is unknown.";
    super(message);
    this.name = "ModelProfileCatalogError";
  }
}

interface CatalogMetadata {
  readonly sources: readonly string[];
  readonly apiPricing: Omit<ModelProfileCatalogPricing, "scope" | "maxInputTokens">;
  /** Overrides the default input-token cap when a lower-priced rate card ends earlier. */
  readonly maxInputTokens?: number;
  readonly reviewedAt?: string;
}

const anthropicOverview = "https://platform.claude.com/docs/en/models/overview";
const anthropicPricing = "https://platform.claude.com/docs/en/about-claude/pricing";
const anthropicModelsOverview = "https://platform.claude.com/docs/en/about-claude/models/overview";
const anthropicSonnet55Overview = "https://platform.claude.com/docs/en/models/sonnet-5-5/overview";
const deepInfraGlmModelApi = "https://deepinfra.com/zai-org/GLM-5.3-Flash/api";
const deepInfraGlmOverview = "https://deepinfra.com/blog/glm-5-3-flash-deepinfra";

const googleGeminiPricing = "https://ai.google.dev/gemini-api/docs/pricing";
const googleGeminiModels = "https://ai.google.dev/gemini-api/docs/models";
const googleGemini4Guide = "https://ai.google.dev/gemini-api/docs/latest-model";
const googleGeminiHeliumGuide = "https://aistudio.google.com/docs/whats-new-gemini-helium";
const googleGeminiHeliumModelCard = "https://deepmind.google/models/model-cards/gemini-helium/";

const mistral5Announcement = "https://mistral.ai/news/mistral-5/";
const mistral5FlashModel = "https://docs.mistral.ai/models/mistral-5-flash";
const mistral5NanoModel = "https://docs.mistral.ai/models/mistral-5-nano";

function openAIModelPage(modelId: string): string {
  return `https://developers.openai.com/api/docs/models/${modelId}`;
}

/** Metadata is pinned to exact profile versions; model IDs are not catalog keys. */
const catalogMetadata: Readonly<Record<string, CatalogMetadata>> = {
  "standard-anthropic-author@1": {
    sources: [anthropicOverview, anthropicPricing],
    // An author's prefix is cached for five minutes (#2043), so the cache-write rate is 1.25x
    // the input rate, not the one-hour 2x a critic profile records.
    apiPricing: {
      inputUsdPerMillion: 4,
      outputUsdPerMillion: 20,
      cacheReadUsdPerMillion: 0.2,
      cacheWriteUsdPerMillion: 5,
    },
    // Claude 4.6 and later (except Haiku 5.5) bill the whole 1M-token window at standard rates.
    maxInputTokens: 1000000,
    reviewedAt: "2026-11-01",
  },
  "standard-anthropic-author@2": {
    sources: [anthropicOverview, anthropicPricing],
    // An author's prefix is cached for five minutes (#2043), so the cache-write rate is 1.25x
    // the input rate, not the one-hour 2x a critic profile records.
    apiPricing: {
      inputUsdPerMillion: 4,
      outputUsdPerMillion: 20,
      cacheReadUsdPerMillion: 0.2,
      cacheWriteUsdPerMillion: 5,
    },
    // Claude 4.6 and later (except Haiku 5.5) bill the whole 1M-token window at standard rates.
    maxInputTokens: 1000000,
    reviewedAt: "2026-11-01",
  },
  // OpenAI reports cache writes on every call that fills its prompt cache, so a critic without a
  // cache-write rate leaves those calls unpriced, which stops a run with a cost limit.
  "economy-openai-critic@1": {
    sources: [openAIModelPage("gpt-6-luna")],
    apiPricing: {
      inputUsdPerMillion: 0.1,
      outputUsdPerMillion: 0.5,
      cacheReadUsdPerMillion: 0.01,
      cacheWriteUsdPerMillion: 0.125,
    },
    // Prompts above 272K tokens bill the whole request at a long-context rate card not modeled.
    maxInputTokens: 272000,
    reviewedAt: "2026-10-23",
  },
  "economy-anthropic-author@1": {
    sources: [anthropicSonnet55Overview, anthropicPricing],
    // Sonnet 5.5 prices a cache read at 0.05x its input rate, not the 0.1x of earlier models.
    // An author's prefix is cached for five minutes (#2043), so the cache-write rate is 1.25x
    // the input rate, not the one-hour 2x a critic profile records.
    apiPricing: {
      inputUsdPerMillion: 2,
      outputUsdPerMillion: 10,
      cacheReadUsdPerMillion: 0.1,
      cacheWriteUsdPerMillion: 2.5,
    },
    // Claude 4.6 and later (except Haiku 5.5) bill the whole 1M-token window at standard rates.
    maxInputTokens: 1000000,
    reviewedAt: "2026-11-01",
  },
  // Version 3 is version 1's model with a larger output budget: the same rate card.
  "economy-anthropic-author@3": {
    sources: [anthropicSonnet55Overview, anthropicPricing],
    apiPricing: {
      inputUsdPerMillion: 2,
      outputUsdPerMillion: 10,
      cacheReadUsdPerMillion: 0.1,
      cacheWriteUsdPerMillion: 2.5,
    },
    maxInputTokens: 1000000,
    reviewedAt: "2026-11-01",
  },
  // Version 6 is version 3's model at high effort: the same rate card.
  "economy-anthropic-author@6": {
    sources: [anthropicSonnet55Overview, anthropicPricing],
    apiPricing: {
      inputUsdPerMillion: 2,
      outputUsdPerMillion: 10,
      cacheReadUsdPerMillion: 0.1,
      cacheWriteUsdPerMillion: 2.5,
    },
    maxInputTokens: 1000000,
    reviewedAt: "2026-11-01",
  },
  "economy-anthropic-author@2": {
    sources: [anthropicModelsOverview, anthropicPricing],
    // Haiku 5.5 bills prompts above 100K tokens at $0.50/$2.50 instead of $0.10/$0.50. A run's
    // full-source prompts pass 100K, so every call is priced at the higher card: an upper bound
    // for a shorter prompt, never an unpriced call. Cache rates keep the 0.1x read multiplier
    // and, as an author's prefix is cached for five minutes (#2043), the 1.25x write multiplier.
    apiPricing: {
      inputUsdPerMillion: 0.5,
      outputUsdPerMillion: 2.5,
      cacheReadUsdPerMillion: 0.05,
      cacheWriteUsdPerMillion: 0.625,
    },
    maxInputTokens: 1000000,
    reviewedAt: "2026-11-01",
  },
  // Version 4 is version 2's model with a larger output budget: the same rate card.
  "economy-anthropic-author@4": {
    sources: [anthropicModelsOverview, anthropicPricing],
    apiPricing: {
      inputUsdPerMillion: 0.5,
      outputUsdPerMillion: 2.5,
      cacheReadUsdPerMillion: 0.05,
      cacheWriteUsdPerMillion: 0.625,
    },
    maxInputTokens: 1000000,
    reviewedAt: "2026-11-01",
  },
  // Version 5 is version 4's model at low effort: the same rate card.
  "economy-anthropic-author@5": {
    sources: [anthropicModelsOverview, anthropicPricing],
    apiPricing: {
      inputUsdPerMillion: 0.5,
      outputUsdPerMillion: 2.5,
      cacheReadUsdPerMillion: 0.05,
      cacheWriteUsdPerMillion: 0.625,
    },
    maxInputTokens: 1000000,
    reviewedAt: "2026-11-01",
  },
  "standard-openai-critic@2": {
    sources: [openAIModelPage("gpt-6.1-sol")],
    apiPricing: {
      inputUsdPerMillion: 2,
      outputUsdPerMillion: 10,
      cacheReadUsdPerMillion: 0.1,
      cacheWriteUsdPerMillion: 2.5,
    },
    maxInputTokens: 272000,
    reviewedAt: "2026-10-23",
  },
  "balanced-openai-critic@1": {
    sources: [openAIModelPage("gpt-6.1-terra")],
    apiPricing: {
      inputUsdPerMillion: 1,
      outputUsdPerMillion: 5,
      cacheReadUsdPerMillion: 0.05,
      cacheWriteUsdPerMillion: 1.25,
    },
    maxInputTokens: 272000,
    reviewedAt: "2026-10-28",
  },
  "balanced-anthropic-critic@1": {
    sources: [anthropicSonnet55Overview, anthropicPricing],
    // Sonnet 5.5 prices a cache read at 0.05x its input rate, not the 0.1x of earlier models.
    apiPricing: {
      inputUsdPerMillion: 2,
      outputUsdPerMillion: 10,
      cacheReadUsdPerMillion: 0.1,
      cacheWriteUsdPerMillion: 4,
    },
    maxInputTokens: 1000000,
    reviewedAt: "2026-11-01",
  },
  "standard-anthropic-critic@1": {
    sources: [anthropicOverview, anthropicPricing],
    apiPricing: {
      inputUsdPerMillion: 4,
      outputUsdPerMillion: 20,
      cacheReadUsdPerMillion: 0.2,
      cacheWriteUsdPerMillion: 8,
    },
    maxInputTokens: 1000000,
    reviewedAt: "2026-10-30",
  },
  // Claude Sonnet 5.6 and Opus 5.6 keep the 5.5 rates. An author's prefix is cached for five
  // minutes (1.25x the input rate to write), a critic's for an hour (2x).
  "economy-anthropic-author@7": {
    sources: [anthropicModelsOverview, anthropicPricing],
    apiPricing: {
      inputUsdPerMillion: 2,
      outputUsdPerMillion: 10,
      cacheReadUsdPerMillion: 0.1,
      cacheWriteUsdPerMillion: 2.5,
    },
    maxInputTokens: 1000000,
    reviewedAt: "2026-12-29",
  },
  "standard-anthropic-author@3": {
    sources: [anthropicModelsOverview, anthropicPricing],
    apiPricing: {
      inputUsdPerMillion: 4,
      outputUsdPerMillion: 20,
      cacheReadUsdPerMillion: 0.2,
      cacheWriteUsdPerMillion: 5,
    },
    maxInputTokens: 1000000,
    reviewedAt: "2026-12-29",
  },
  "balanced-anthropic-critic@2": {
    sources: [anthropicModelsOverview, anthropicPricing],
    apiPricing: {
      inputUsdPerMillion: 2,
      outputUsdPerMillion: 10,
      cacheReadUsdPerMillion: 0.1,
      cacheWriteUsdPerMillion: 4,
    },
    maxInputTokens: 1000000,
    reviewedAt: "2026-12-29",
  },
  "standard-anthropic-critic@2": {
    sources: [anthropicModelsOverview, anthropicPricing],
    apiPricing: {
      inputUsdPerMillion: 4,
      outputUsdPerMillion: 20,
      cacheReadUsdPerMillion: 0.2,
      cacheWriteUsdPerMillion: 8,
    },
    maxInputTokens: 1000000,
    reviewedAt: "2026-12-29",
  },
  "standard-openai-critic@3": {
    sources: [openAIModelPage("gpt-6.2-sol")],
    apiPricing: {
      inputUsdPerMillion: 2,
      outputUsdPerMillion: 10,
      cacheReadUsdPerMillion: 0.1,
      cacheWriteUsdPerMillion: 2.5,
    },
    maxInputTokens: 272000,
    reviewedAt: "2026-12-29",
  },
  "premium-openai-critic@2": {
    sources: [openAIModelPage("gpt-6.3-astra")],
    apiPricing: {
      inputUsdPerMillion: 8,
      outputUsdPerMillion: 40,
      cacheReadUsdPerMillion: 0.4,
      cacheWriteUsdPerMillion: 10,
    },
    maxInputTokens: 272000,
    reviewedAt: "2026-12-29",
  },
  "dev-deepinfra-glm-author@1": {
    sources: [deepInfraGlmModelApi, deepInfraGlmOverview],
    apiPricing: { inputUsdPerMillion: 0.15, outputUsdPerMillion: 0.5 },
    reviewedAt: "2026-10-02",
  },
  "dev-google-gemini-author@2": {
    sources: [googleGeminiPricing, googleGeminiModels],
    apiPricing: { inputUsdPerMillion: 0.75, outputUsdPerMillion: 3.75 },
    reviewedAt: "2026-10-04",
  },
  // Gemini 4 caches implicitly: a cache read costs 5% of the input rate and a write is not billed.
  // Helium's rate is flat across its 1M-token window.
  "balanced-google-author@2": {
    sources: [googleGeminiHeliumGuide, googleGeminiHeliumModelCard],
    apiPricing: {
      inputUsdPerMillion: 1.5,
      outputUsdPerMillion: 7.5,
      cacheReadUsdPerMillion: 0.075,
    },
    maxInputTokens: 1000000,
    reviewedAt: "2026-12-23",
  },
  // Carbon and Argon carry the list rate that starts on 2026-12-01; the $2/$10 introductory rate
  // before it is not modeled, so an estimate is an upper bound until then.
  "standard-google-author@1": {
    sources: [googleGemini4Guide, googleGeminiPricing],
    apiPricing: { inputUsdPerMillion: 4, outputUsdPerMillion: 20, cacheReadUsdPerMillion: 0.2 },
    reviewedAt: "2026-11-12",
  },
  "standard-google-argon-author@1": {
    sources: [googleGemini4Guide, googleGeminiPricing],
    apiPricing: { inputUsdPerMillion: 4, outputUsdPerMillion: 20, cacheReadUsdPerMillion: 0.2 },
    reviewedAt: "2026-11-12",
  },
  // Global-endpoint list rates; Mistral's EU regional endpoint costs more and is not used.
  "dev-mistral-author@2": {
    sources: [mistral5FlashModel, mistral5Announcement],
    apiPricing: {
      inputUsdPerMillion: 0.21,
      outputUsdPerMillion: 0.6,
      cacheReadUsdPerMillion: 0.025,
    },
    maxInputTokens: 1000000,
    reviewedAt: "2026-12-23",
  },
  "dev-mistral-nano-author@1": {
    sources: [mistral5NanoModel, mistral5Announcement],
    apiPricing: {
      inputUsdPerMillion: 0.105,
      outputUsdPerMillion: 0.3,
      cacheReadUsdPerMillion: 0.0125,
    },
    maxInputTokens: 1000000,
    reviewedAt: "2026-12-23",
  },
};

const defaultMaxInputTokens = 200000;
const pricingScope = {
  scope: "standard-uncached-text-api",
} as const;

const presetDefinitions: readonly ModelProfilePreset[] = [
  {
    id: "economy",
    label: "Economy — unvalidated",
    tier: "economy",
    author: { id: "economy-anthropic-author", version: 5 },
    critic: { id: "economy-openai-critic", version: 1 },
  },
  {
    id: "balanced",
    label: "Balanced — unvalidated",
    tier: "standard",
    author: { id: "economy-anthropic-author", version: 7 },
    critic: { id: "balanced-openai-critic", version: 1 },
  },
  {
    id: "standard",
    label: "Standard — unvalidated",
    tier: "standard",
    author: { id: "standard-anthropic-author", version: 2 },
    critic: { id: "standard-openai-critic", version: 3 },
  },
  // Claude Opus 5.6 keeps content for 30 days, so its presets are offered only where the deployment
  // allows that; elsewhere the preset each replaces stays, with Claude Opus 5.5.
  {
    id: "standard-opus-5-6",
    label: "Standard — unvalidated",
    tier: "standard",
    author: { id: "standard-anthropic-author", version: 3 },
    critic: { id: "standard-openai-critic", version: 3 },
    replaces: "standard",
  },
  {
    id: "high-standard",
    label: "High standard — unvalidated",
    tier: "premium",
    author: { id: "standard-anthropic-author", version: 3 },
    critic: { id: "premium-openai-critic", version: 2 },
  },
  // Anthropic only, for when no OpenAI budget is available: a different Claude model reviews.
  {
    id: "balanced-anthropic",
    label: "Balanced, Anthropic only — unvalidated",
    tier: "standard",
    author: { id: "economy-anthropic-author", version: 7 },
    critic: { id: "standard-anthropic-critic", version: 1 },
  },
  {
    id: "standard-anthropic",
    label: "Standard, Anthropic only — unvalidated",
    tier: "standard",
    author: { id: "standard-anthropic-author", version: 2 },
    critic: { id: "balanced-anthropic-critic", version: 2 },
  },
  {
    id: "balanced-anthropic-opus-5-6",
    label: "Balanced, Anthropic only — unvalidated",
    tier: "standard",
    author: { id: "economy-anthropic-author", version: 7 },
    critic: { id: "standard-anthropic-critic", version: 2 },
    replaces: "balanced-anthropic",
  },
  {
    id: "standard-anthropic-opus-5-6",
    label: "Standard, Anthropic only — unvalidated",
    tier: "standard",
    author: { id: "standard-anthropic-author", version: 3 },
    critic: { id: "balanced-anthropic-critic", version: 2 },
    replaces: "standard-anthropic",
  },
  {
    id: "balanced-google",
    label: "Balanced, Google writer — unvalidated",
    tier: "standard",
    author: { id: "balanced-google-author", version: 2 },
    critic: { id: "balanced-openai-critic", version: 1 },
  },
  {
    id: "standard-google",
    label: "Standard, Google writer — unvalidated",
    tier: "standard",
    author: { id: "standard-google-author", version: 1 },
    critic: { id: "standard-openai-critic", version: 3 },
  },
  {
    id: "development-glm",
    label: "Development — GLM Flash — unvalidated",
    tier: "economy",
    author: { id: "dev-deepinfra-glm-author", version: 1 },
    critic: { id: "economy-openai-critic", version: 1 },
  },
  {
    id: "development-gemini",
    label: "Development — Gemini Flash — unvalidated",
    tier: "economy",
    author: { id: "dev-google-gemini-author", version: 2 },
    critic: { id: "economy-openai-critic", version: 1 },
  },
  {
    id: "development-mistral",
    label: "Development — Mistral 5 Flash (preview) — unvalidated",
    tier: "economy",
    author: { id: "dev-mistral-author", version: 2 },
    critic: { id: "economy-openai-critic", version: 1 },
  },
  {
    id: "development-mistral-nano",
    label: "Development — Mistral 5 Nano (preview) — unvalidated",
    tier: "economy",
    author: { id: "dev-mistral-nano-author", version: 1 },
    critic: { id: "economy-openai-critic", version: 1 },
  },
];

function detachedPreset(preset: ModelProfilePreset): ModelProfilePreset {
  defaultModelProfileRegistry.resolve(preset.author.id, preset.author.version, "author");
  defaultModelProfileRegistry.resolve(preset.critic.id, preset.critic.version, "critic");
  return {
    id: preset.id,
    label: preset.label,
    tier: preset.tier,
    author: { ...preset.author },
    critic: { ...preset.critic },
    ...(preset.replaces === undefined ? {} : { replaces: preset.replaces }),
  };
}

/** Whether a preset's author or critic is a testing-only model. */
export function isTestingOnlyPreset({
  author,
  critic,
}: Pick<ModelProfilePreset, "author" | "critic">): boolean {
  return (
    isTestingOnlyModel(
      defaultModelProfileRegistry.resolve(author.id, author.version, "author").modelId,
    ) ||
    isTestingOnlyModel(
      defaultModelProfileRegistry.resolve(critic.id, critic.version, "critic").modelId,
    )
  );
}

/** Whether a preset sends material to a model whose provider keeps it. */
export function isContentRetainedPreset({
  author,
  critic,
}: Pick<ModelProfilePreset, "author" | "critic">): boolean {
  return (
    isContentRetainedModel(
      defaultModelProfileRegistry.resolve(author.id, author.version, "author").modelId,
    ) ||
    isContentRetainedModel(
      defaultModelProfileRegistry.resolve(critic.id, critic.version, "critic").modelId,
    )
  );
}

/**
 * The pairs presets held before their models were replaced on 2026-12-29. No screen offers them,
 * but a workspace that keeps only its model ids still finds its profiles here.
 */
export const formerPresetPairs: readonly Pick<ModelProfilePreset, "author" | "critic">[] = [
  {
    author: { id: "economy-anthropic-author", version: 6 },
    critic: { id: "balanced-openai-critic", version: 1 },
  },
  {
    author: { id: "standard-anthropic-author", version: 2 },
    critic: { id: "standard-openai-critic", version: 2 },
  },
  {
    author: { id: "economy-anthropic-author", version: 6 },
    critic: { id: "standard-anthropic-critic", version: 1 },
  },
  {
    author: { id: "standard-anthropic-author", version: 2 },
    critic: { id: "balanced-anthropic-critic", version: 1 },
  },
];

/** Profiles a person can pick for a custom pair although no preset uses them. */
const customOnlyReferences = [
  { id: "standard-google-argon-author", version: 1, role: "author" as const },
  { id: "economy-anthropic-author", version: 6, role: "author" as const },
  { id: "balanced-anthropic-critic", version: 1, role: "critic" as const },
  { id: "standard-openai-critic", version: 2, role: "critic" as const },
];

export function listModelProfileCatalog(): ModelProfileCatalogEntry[] {
  const activeReferences = [
    ...presetDefinitions.flatMap((preset) => [
      { ...preset.author, role: "author" as const },
      { ...preset.critic, role: "critic" as const },
    ]),
    ...customOnlyReferences,
  ];
  const uniqueReferences = new Map(
    activeReferences.map((reference) => [`${reference.id}@${reference.version}`, reference]),
  );
  return [...uniqueReferences.values()].map(({ id, version, role }) => {
    const profile = defaultModelProfileRegistry.resolve(id, version, role);
    const metadata = catalogMetadata[`${profile.id}@${profile.version}`];
    if (metadata === undefined) throw new ModelProfileCatalogError("missing-metadata");
    const effortSource = modelProfileEffortSource(profile);
    return {
      profile,
      reviewedAt: metadata.reviewedAt ?? "2026-09-30",
      sources:
        effortSource === undefined || metadata.sources.includes(effortSource)
          ? [...metadata.sources]
          : [...metadata.sources, effortSource],
      qualityStatus: "unvalidated",
      availabilityStatus: "not-checked",
      apiPricing: {
        ...metadata.apiPricing,
        maxInputTokens: metadata.maxInputTokens ?? defaultMaxInputTokens,
        ...pricingScope,
      },
      effortLevels: allowedModelProfileEfforts(profile),
    };
  });
}

export function listModelProfilePresets(): ModelProfilePreset[] {
  return presetDefinitions.map(detachedPreset);
}

export function getModelProfilePreset(id: string): ModelProfilePreset {
  const preset = presetDefinitions.find((candidate) => candidate.id === id);
  if (preset === undefined) throw new ModelProfileCatalogError("unknown-preset");
  return detachedPreset(preset);
}
