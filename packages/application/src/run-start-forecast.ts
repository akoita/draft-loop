import type { AgentRole } from "@draft-loop/domain";

import { presetProfileReferencesFor } from "./hosted-default-model-profiles.js";
import type { ApplicationService, ModelProfileReferences, WorkspaceDescriptor } from "./index.js";
import { defaultModelProfileRegistry } from "./model-profiles.js";
import type { PricedModel } from "./provider-model-pricing.js";
import {
  forecastForRounds,
  forecastRunCostBeforeStart,
  revisionProbablyFits,
} from "./run-cost-forecast.js";

/** What a run started now will probably cost, for the person deciding whether to start it. */
export interface RunStartForecast {
  /** A first draft and its critique, at their usual cost. */
  readonly lowUsd: number;
  /** Every allowed round at the high estimate, never above the run's own limit. */
  readonly highUsd: number;
  /** Whether the run's cost limit probably leaves room for a revision after the first draft. */
  readonly revisionLikely: boolean;
}

export interface RunStartForecastRequest {
  readonly root: string;
  readonly workspace: WorkspaceDescriptor;
  /** The pair that applies to the run; without one, the preset of the workspace's models. */
  readonly modelProfiles?: ModelProfileReferences | undefined;
}

function selection(
  role: AgentRole,
  request: RunStartForecastRequest,
  pair: ModelProfileReferences | undefined,
): PricedModel {
  const reference = pair?.[role];
  if (reference === undefined) {
    const { company, model } = request.workspace[role];
    return { company, modelId: model, role };
  }
  const profile = defaultModelProfileRegistry.resolve(reference.id, reference.version, role);
  const effort = reference.effort ?? profile.runtime.effort;
  return {
    company: profile.provider,
    modelId: profile.modelId,
    role,
    profile: {
      ...profile,
      runtime: { ...profile.runtime, ...(effort === undefined ? {} : { effort }) },
    },
  };
}

/**
 * The forecast of a run before it starts (#4138), from the evidence it would send in full. It
 * calls no provider and writes nothing. Undefined when the run would send picked excerpts, whose
 * size is not known yet, or when a model has no catalog price.
 */
export async function forecastRunStart(
  service: Pick<ApplicationService, "previewEvidenceMode">,
  request: RunStartForecastRequest,
): Promise<RunStartForecast | undefined> {
  const pair = request.modelProfiles ?? presetProfileReferencesFor(request.workspace);
  const preview = await service.previewEvidenceMode?.({
    root: request.root,
    ...(pair === undefined ? {} : { modelProfiles: pair }),
  });
  if (preview?.effectiveMode !== "full-source" || preview.evidenceCharacters === undefined) {
    return undefined;
  }
  const forecast = forecastRunCostBeforeStart({
    author: selection("author", request, pair),
    critic: selection("critic", request, pair),
    evidenceCharacters: preview.evidenceCharacters,
  });
  if (forecast === undefined) return undefined;
  const { maxCostUsd, maxRounds } = request.workspace;
  const limit = maxCostUsd ?? Number.POSITIVE_INFINITY;
  const { highUsd } = forecastForRounds(forecast, maxRounds);
  return {
    lowUsd: Math.min(forecast.firstDraftUsd, limit),
    highUsd: Math.min(highUsd, limit),
    revisionLikely: maxRounds > 1 && revisionProbablyFits(forecast, maxCostUsd),
  };
}
