import type { RunSpanAttributes, RunSpanName } from "@draft-loop/domain/run-span";
import {
  forecastForRounds,
  type RunCostForecast,
  runCostForecastOf,
  runCostForecastVersion,
} from "./run-cost-forecast.js";

/**
 * Cost forecasts in the daily digest (#4138): each run that reached review, its real cost beside
 * what was forecast before its first paid call. It says whether the forecast can be trusted for a
 * price or a limit. Numbers only.
 */
export interface DigestForecast {
  readonly version: number;
  /** Runs that reached review that day and carry a forecast of this version. */
  readonly runs: number;
  /** The median distance between forecast and real cost, as a share of the real cost. */
  readonly medianError: number | null;
  /** Of those runs, the ones that cost no more than the high estimate. */
  readonly underHigh: number;
  /** Sums, so days add up. */
  readonly likelyUsd: number;
  readonly actualUsd: number;
}

interface ForecastSpan {
  readonly runId: string;
  readonly name: RunSpanName;
  readonly attributes: RunSpanAttributes;
}

const round = (value: number): number => Math.round(value * 10_000) / 10_000;

/** Reduces one day's spans to its forecast section. */
export function digestForecast(spans: readonly ForecastSpan[]): DigestForecast {
  const forecasts = new Map<string, RunCostForecast>();
  const costs = new Map<string, { readonly rounds: number; readonly usd: number }>();
  for (const { runId, name, attributes } of spans) {
    if (name === "run_phase") {
      const forecast = runCostForecastOf(attributes);
      if (forecast?.version === runCostForecastVersion) forecasts.set(runId, forecast);
      continue;
    }
    // A run stopped by its limit or by the person did not cost what a whole run costs.
    if (name !== "evaluate_run") continue;
    if (attributes["draftloop.quality.state"] !== "awaiting-approval") continue;
    const rounds = attributes["draftloop.round"];
    const usd = attributes["draftloop.estimated_usd"];
    if (typeof rounds !== "number" || typeof usd !== "number" || usd <= 0) continue;
    // The cost adds up over a run's rounds, so its last arrival at review holds all of it.
    if (usd >= (costs.get(runId)?.usd ?? 0)) costs.set(runId, { rounds, usd });
  }

  const errors: number[] = [];
  let underHigh = 0;
  let likelyUsd = 0;
  let actualUsd = 0;
  for (const [runId, { rounds, usd }] of costs) {
    const forecast = forecasts.get(runId);
    if (forecast === undefined) continue;
    const expected = forecastForRounds(forecast, rounds);
    errors.push(Math.abs(expected.likelyUsd - usd) / usd);
    if (usd <= expected.highUsd) underHigh += 1;
    likelyUsd += expected.likelyUsd;
    actualUsd += usd;
  }
  errors.sort((a, b) => a - b);
  const middle = errors.length / 2;
  const median =
    errors.length === 0
      ? null
      : ((errors[Math.ceil(middle) - 1] as number) + (errors[Math.floor(middle)] as number)) / 2;
  return {
    version: runCostForecastVersion,
    runs: errors.length,
    medianError: median === null ? null : round(median),
    underHigh,
    likelyUsd: round(likelyUsd),
    actualUsd: round(actualUsd),
  };
}
