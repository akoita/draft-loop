import type { RunSpanAttributes } from "@draft-loop/domain/run-span";
import type { JsonObject, ModelRequest } from "@draft-loop/providers";
import { catalogModelPricing, type PricedModel } from "./provider-model-pricing.js";

/*
 * What a run will probably cost (#4138), worked out from its real first requests before anything is
 * paid. The guards in `call-cost-guard.ts` price the worst case of one call and
 * `first-draft-budget.ts` the least a run needs; this is the usual cost of the whole run, so a
 * price or a limit can be checked against it. Numbers only: it never holds candidate material.
 */

/** Raised whenever a constant below changes, so forecasts of two versions are never averaged. */
export const runCostForecastVersion = 1;

export interface RunCostForecast {
  readonly version: number;
  /** The plan, its review, the first draft and its critique. */
  readonly firstDraftUsd: number;
  /** One revision and its critique. */
  readonly laterRoundUsd: number;
}

/** Characters per token of career evidence sent as JSON, between English and French prose. */
const charactersPerToken = 3.7;
/**
 * The times a round's author calls pay to store their shared prompt. The author's cache lasts five
 * minutes and a plan or a draft often takes longer, so the prompt is stored again.
 */
const authorPromptWritesPerRound = 2;
/** The times a round's critic calls read their stored prompt again; its cache lasts an hour. */
const criticPromptReadsPerRound = 2;
/** Usual answer lengths at medium effort: a fixed part, and a part that grows with the evidence. */
const firstDraftOutput = { tokens: 10_000, perEvidenceToken: 0.13 };
const revisionOutput = { tokens: 6_000, perEvidenceToken: 0.05 };
/** The critic's answers in one round. */
const criticOutputTokens = 10_000;
/** How much more a writer answers at a level above medium, thinking included. */
const highEffortOutput = 1.6;
/** A forecast's high estimate, as a multiple of its likely cost. */
const highEstimateFactor = 1.5;

/** What a prompt holds besides its evidence, about: instructions, requirements and the brief. */
const usualPromptCharactersBesideEvidence = 50_000;

type AuthorEffort = NonNullable<ModelRequest["model"]["profile"]>["runtime"]["effort"];

const outputFactor = (effort: AuthorEffort | undefined): number =>
  effort === "high" || effort === "xhigh" || effort === "max" ? highEffortOutput : 1;

const promptTokens = (request: ModelRequest<JsonObject>): number =>
  (request.systemPrompt.length + JSON.stringify(request.input).length) / charactersPerToken;

const usd = (value: number): number => Math.round(value * 10_000) / 10_000;

/**
 * The usual cost of a run from its plan request and its plan review request, which carry the
 * prompts every later call of each role shares. Undefined when a model has no catalog price.
 */
export function forecastRunCost(
  planRequest: ModelRequest<JsonObject>,
  reviewRequest: ModelRequest<JsonObject>,
): RunCostForecast | undefined {
  return forecastFor({
    author: planRequest.model,
    critic: reviewRequest.model,
    authorPrompt: promptTokens(planRequest),
    criticPrompt: promptTokens(reviewRequest),
  });
}

/**
 * The usual cost of a run before it starts, from the size of the evidence it would send in full.
 * Rougher than `forecastRunCost`: the rest of each prompt is taken at its usual size.
 */
export function forecastRunCostBeforeStart(input: {
  readonly author: PricedModel;
  readonly critic: PricedModel;
  readonly evidenceCharacters: number;
}): RunCostForecast | undefined {
  const prompt =
    (input.evidenceCharacters + usualPromptCharactersBesideEvidence) / charactersPerToken;
  return forecastFor({ ...input, authorPrompt: prompt, criticPrompt: prompt });
}

function forecastFor(input: {
  readonly author: PricedModel;
  readonly critic: PricedModel;
  /** The tokens of the prompt every call of the role shares. */
  readonly authorPrompt: number;
  readonly criticPrompt: number;
}): RunCostForecast | undefined {
  const author = catalogModelPricing(input.author);
  const critic = catalogModelPricing(input.critic);
  if (author === undefined || critic === undefined) return undefined;

  const { authorPrompt, criticPrompt } = input;
  const authorWrite = author.cacheWriteInputUsdPerMillionTokens ?? author.inputUsdPerMillionTokens;
  const criticWrite = critic.cacheWriteInputUsdPerMillionTokens ?? critic.inputUsdPerMillionTokens;
  const criticRead = critic.cachedInputUsdPerMillionTokens ?? critic.inputUsdPerMillionTokens;
  const effort = outputFactor(input.author.profile?.runtime.effort);

  const roundUsd = (output: typeof firstDraftOutput): number =>
    (authorPromptWritesPerRound * authorPrompt * authorWrite +
      effort *
        (output.tokens + output.perEvidenceToken * authorPrompt) *
        author.outputUsdPerMillionTokens +
      criticPromptReadsPerRound * criticPrompt * criticRead +
      criticOutputTokens * critic.outputUsdPerMillionTokens) /
    1_000_000;
  const criticPromptWriteUsd = (criticPrompt * criticWrite) / 1_000_000;

  return {
    version: runCostForecastVersion,
    firstDraftUsd: usd(roundUsd(firstDraftOutput) + criticPromptWriteUsd),
    laterRoundUsd: usd(roundUsd(revisionOutput)),
  };
}

/** What a run of this many rounds probably costs, and what it seldom passes. */
export function forecastForRounds(
  forecast: RunCostForecast,
  rounds: number,
): { readonly likelyUsd: number; readonly highUsd: number } {
  const likely = forecast.firstDraftUsd + Math.max(0, rounds - 1) * forecast.laterRoundUsd;
  return { likelyUsd: usd(likely), highUsd: usd(likely * highEstimateFactor) };
}

/**
 * What a revision that follows the draft at once needs next to the whole first round: a third of
 * the writing and a critique like the first one (`revision-budget.ts`).
 */
const revisionShareOfFirstRound = 1 / 2;

/**
 * Whether a run's cost limit probably leaves room for a revision. The engine starts one only when
 * what is left covers it.
 */
export function revisionProbablyFits(
  forecast: RunCostForecast,
  maxCostUsd: number | undefined,
): boolean {
  return (
    maxCostUsd === undefined ||
    forecast.firstDraftUsd * (1 + revisionShareOfFirstRound) <= maxCostUsd
  );
}

/** The phase name of the span that carries a run's forecast. */
export const runCostForecastPhase = "cost-forecast";

/** The forecast as the attributes of its `run_phase` span. */
export function runCostForecastAttributes(forecast: RunCostForecast): RunSpanAttributes {
  return {
    "draftloop.phase": runCostForecastPhase,
    "draftloop.forecast.version": forecast.version,
    "draftloop.forecast.first_draft_usd": forecast.firstDraftUsd,
    "draftloop.forecast.later_round_usd": forecast.laterRoundUsd,
  };
}

/** The forecast a span carries, or `undefined` when it is another span. */
export function runCostForecastOf(attributes: RunSpanAttributes): RunCostForecast | undefined {
  if (attributes["draftloop.phase"] !== runCostForecastPhase) return undefined;
  const version = attributes["draftloop.forecast.version"];
  const firstDraftUsd = attributes["draftloop.forecast.first_draft_usd"];
  const laterRoundUsd = attributes["draftloop.forecast.later_round_usd"];
  return typeof version === "number" &&
    typeof firstDraftUsd === "number" &&
    typeof laterRoundUsd === "number"
    ? { version, firstDraftUsd, laterRoundUsd }
    : undefined;
}
