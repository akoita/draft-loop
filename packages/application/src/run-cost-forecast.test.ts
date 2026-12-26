import type { JsonObject, ModelRequest } from "@draft-loop/providers";
import { describe, expect, it } from "vitest";

import { digestForecast } from "./forecast-digest.js";
import { digestLatency } from "./latency-trend.js";
import {
  forecastForRounds,
  forecastRunCost,
  type RunCostForecast,
  runCostForecastAttributes,
  runCostForecastOf,
} from "./run-cost-forecast.js";

// Invented prompt sizes only (#4138).
function request(modelId: string, characters: number): ModelRequest<JsonObject> {
  const role = modelId.startsWith("claude") ? "author" : "critic";
  return {
    model: {
      company: role === "author" ? "anthropic" : "openai",
      modelId,
      role,
    },
    systemPrompt: "s",
    input: { evidence: "x".repeat(characters) },
  } as unknown as ModelRequest<JsonObject>;
}
function forecast(characters: number, author = "claude-sonnet-5-5"): RunCostForecast {
  const made = forecastRunCost(request(author, characters), request("gpt-6.1-terra", characters));
  if (made === undefined) throw new Error("Both models have a catalog price.");
  return made;
}

describe("the cost forecast of a run (#4138)", () => {
  it("grows with the evidence and costs less with a cheaper writer", () => {
    expect(forecast(600_000).firstDraftUsd).toBeGreaterThan(forecast(100_000).firstDraftUsd * 2);
    expect(forecast(600_000, "claude-haiku-5-5").firstDraftUsd).toBeLessThan(
      forecast(600_000).firstDraftUsd / 2,
    );
  });

  it("costs more when the writer thinks at a high level", () => {
    const plain = request("claude-sonnet-5-5", 400_000);
    const high = {
      ...plain,
      model: { ...plain.model, profile: { runtime: { effort: "high" } } },
    } as unknown as ModelRequest<JsonObject>;
    const review = request("gpt-6.1-terra", 400_000);
    // A profile without its own id prices like the model itself, so only the effort differs.
    expect(forecastRunCost(high, review)?.firstDraftUsd).toBeGreaterThan(
      forecastRunCost(plain, review)?.firstDraftUsd ?? Number.POSITIVE_INFINITY,
    );
  });

  it("adds a round's cost for each round after the first", () => {
    const made = { version: 1, firstDraftUsd: 1, laterRoundUsd: 0.5 };
    expect(forecastForRounds(made, 1)).toEqual({ likelyUsd: 1, highUsd: 1.5 });
    expect(forecastForRounds(made, 3)).toEqual({ likelyUsd: 2, highUsd: 3 });
  });

  it("forecasts nothing for a model without a catalog price", () => {
    expect(
      forecastRunCost(request("claude-unknown", 10), request("gpt-6.1-terra", 10)),
    ).toBeUndefined();
  });

  it("reads back the forecast its span carries, and nothing from another span", () => {
    const made = forecast(100_000);
    expect(runCostForecastOf(runCostForecastAttributes(made))).toEqual(made);
    expect(runCostForecastOf({ "draftloop.phase": "coverage-candidates" })).toBeUndefined();
  });
});

describe("cost forecasts in the daily digest (#4138)", () => {
  const made = { version: 1, firstDraftUsd: 1, laterRoundUsd: 0.5 };
  const planned = (runId: string) => ({
    runId,
    name: "run_phase" as const,
    attributes: runCostForecastAttributes(made),
    durationMs: 0,
  });
  const finished = (runId: string, rounds: number, usd: number, state = "awaiting-approval") => ({
    runId,
    name: "evaluate_run" as const,
    attributes: {
      "draftloop.round": rounds,
      "draftloop.estimated_usd": usd,
      "draftloop.quality.state": state,
    },
  });

  it("compares each run's cost with its forecast for the rounds it took", () => {
    const digest = digestForecast([
      planned("run-1"),
      finished("run-1", 1, 0.8),
      finished("run-1", 2, 2),
      planned("run-2"),
      finished("run-2", 1, 2),
      // No forecast, no cost, and a run its limit stopped: none is compared.
      finished("run-3", 1, 1),
      planned("run-4"),
      planned("run-5"),
      finished("run-5", 1, 0.4, "budget-exhausted"),
    ]);
    expect(digest).toEqual({
      version: 1,
      runs: 2,
      medianError: 0.375,
      underHigh: 1,
      likelyUsd: 2.5,
      actualUsd: 4,
    });
  });

  it("says nothing on a day without a comparable run", () => {
    expect(digestForecast([planned("run-1")])).toMatchObject({ runs: 0, medianError: null });
  });

  it("is not counted as work in the step latencies", () => {
    expect(digestLatency([planned("run-1")])).toEqual([]);
  });
});
