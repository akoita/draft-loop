import type { ModelSelection } from "@draft-loop/domain";
import type { ModelPricing } from "@draft-loop/providers";
import {
  googleGemini4HydrogenModelId,
  googleGeminiCompany,
} from "@draft-loop/providers/model-identities";
import { listModelProfileCatalog, type ModelProfileCatalogEntry } from "./model-profile-catalog.js";

/** What a price depends on: the model, the role it plays and its profile. */
export type PricedModel = Omit<ModelSelection, "promptTemplateVersion"> & Partial<ModelSelection>;

function adapterPricing({ apiPricing }: ModelProfileCatalogEntry): ModelPricing {
  return {
    inputUsdPerMillionTokens: apiPricing.inputUsdPerMillion,
    outputUsdPerMillionTokens: apiPricing.outputUsdPerMillion,
    // Without a recorded cache-read rate, a cached read is billed as standard input: it never
    // costs more, so the estimate stays an upper bound rather than unknown.
    cachedInputUsdPerMillionTokens:
      apiPricing.cacheReadUsdPerMillion ?? apiPricing.inputUsdPerMillion,
    ...(apiPricing.cacheWriteUsdPerMillion === undefined
      ? {}
      : { cacheWriteInputUsdPerMillionTokens: apiPricing.cacheWriteUsdPerMillion }),
    maxInputTokens: apiPricing.maxInputTokens,
  };
}

function servesModel(entry: ModelProfileCatalogEntry, model: PricedModel): boolean {
  return entry.profile.provider === model.company && entry.profile.modelId === model.modelId;
}

/** Rates reviewed on 2026-11-12 for a model that is no longer offered, so a resumed run is priced. */
const retiredHydrogenPricing: ModelPricing = {
  inputUsdPerMillionTokens: 1.5,
  outputUsdPerMillionTokens: 7.5,
  cachedInputUsdPerMillionTokens: 0.075,
  maxInputTokens: 1000000,
};

/**
 * The catalog's API rates for the model a run calls, so each call records an estimated cost.
 * The selected profile decides when it is known; otherwise the model must have one agreed price
 * across the catalog entries that serve the selection's role, since an author's cache write is
 * priced at its five-minute lifetime and a critic's at the hour (#2043). Anything else stays
 * unpriced rather than guessed.
 */
export function catalogModelPricing(
  model: PricedModel,
  catalog: readonly ModelProfileCatalogEntry[] = listModelProfileCatalog(),
): ModelPricing | undefined {
  if (model.company === googleGeminiCompany && model.modelId === googleGemini4HydrogenModelId) {
    return retiredHydrogenPricing;
  }
  const { profile } = model;
  const selected =
    profile === undefined
      ? undefined
      : catalog.find(
          (entry) =>
            entry.profile.id === profile.id &&
            entry.profile.version === profile.version &&
            servesModel(entry, model),
        );
  if (selected !== undefined) return adapterPricing(selected);
  const serving = catalog.filter((entry) => servesModel(entry, model));
  const inRole = serving.filter((entry) => entry.profile.roles.includes(model.role));
  const prices = (inRole.length > 0 ? inRole : serving).map(adapterPricing);
  const [first] = prices;
  if (first === undefined) return undefined;
  const agreed = prices.every((price) => JSON.stringify(price) === JSON.stringify(first));
  return agreed ? first : undefined;
}
