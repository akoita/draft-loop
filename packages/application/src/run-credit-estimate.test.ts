import type { ModelProfileTier } from "@draft-loop/domain/model-profile";
import { describe, expect, it } from "vitest";
import { getModelProfilePreset } from "./model-profile-catalog.js";
import { createModelProfileRegistry, defaultModelProfileRegistry } from "./model-profiles.js";
import {
  estimateRunCredits,
  RunCreditEstimateError,
  resolveRunCreditTiers,
  runCreditEstimateVersion,
} from "./run-credit-estimate.js";

const tiers: readonly ModelProfileTier[] = ["economy", "standard", "premium"];

describe("estimateRunCredits", () => {
  it("is version 3", () => {
    expect(runCreditEstimateVersion).toBe(3);
    expect(
      estimateRunCredits({ authorTier: "economy", criticTier: "economy", maxRounds: 1 }).version,
    ).toBe(3);
  });

  it.each([
    [undefined, undefined, 1],
    ["low", "low", 1],
    ["medium", "provider-default", 1],
    ["high", undefined, 2],
    [undefined, "xhigh", 2],
    ["max", "high", 2],
  ] as const)(
    "prices an author at %s and a critic at %s reasoning on a standard pair at base %i",
    (authorEffort, criticEffort, base) => {
      const estimate = estimateRunCredits({
        authorTier: "standard",
        criticTier: "economy",
        authorEffort,
        criticEffort,
        maxRounds: 3,
      });
      expect(estimate.basis).toEqual({
        base,
        premium: false,
        highReasoning: base === 2,
        roundBlocks: 2,
      });
      expect(estimate.credits).toBe(base * 2);
    },
  );

  it("doubles a premium pair once, whatever its reasoning level", () => {
    const estimate = estimateRunCredits({
      authorTier: "premium",
      criticTier: "standard",
      authorEffort: "max",
      maxRounds: 2,
    });
    expect(estimate.credits).toBe(2);
    expect(estimate.basis).toMatchObject({ base: 2, premium: true, highReasoning: true });
  });

  it.each([
    [1, 1],
    [2, 1],
    [3, 2],
    [4, 2],
    [5, 3],
    [10, 5],
  ])("prices %i rounds on a non-premium pair at %i credits", (maxRounds, credits) => {
    for (const authorTier of ["economy", "standard"] as const) {
      for (const criticTier of ["economy", "standard"] as const) {
        const estimate = estimateRunCredits({ authorTier, criticTier, maxRounds });
        expect(estimate.credits).toBe(credits);
        expect(estimate.basis).toEqual({
          base: 1,
          premium: false,
          highReasoning: false,
          roundBlocks: credits,
        });
      }
    }
  });

  it.each([
    [1, 2],
    [2, 2],
    [3, 4],
    [4, 4],
    [5, 6],
    [10, 10],
  ])("prices %i rounds with a premium model at %i credits", (maxRounds, credits) => {
    for (const other of tiers) {
      for (const [authorTier, criticTier] of [
        ["premium", other],
        [other, "premium"],
      ] as const) {
        const estimate = estimateRunCredits({ authorTier, criticTier, maxRounds });
        expect(estimate.credits).toBe(credits);
        expect(estimate.basis).toEqual({
          base: 2,
          premium: true,
          highReasoning: false,
          roundBlocks: credits / 2,
        });
      }
    }
  });

  it("never prices more rounds below fewer", () => {
    for (const authorTier of tiers) {
      for (const criticTier of tiers) {
        let previous = 0;
        for (let maxRounds = 1; maxRounds <= 12; maxRounds += 1) {
          const { credits } = estimateRunCredits({ authorTier, criticTier, maxRounds });
          expect(credits).toBeGreaterThanOrEqual(previous);
          previous = credits;
        }
      }
    }
  });

  it("carries only numbers and flags", () => {
    const estimate = estimateRunCredits({
      authorTier: "premium",
      criticTier: "standard",
      maxRounds: 4,
    });
    expect(Object.keys(estimate).sort()).toEqual(["basis", "credits", "version"]);
    expect(Object.keys(estimate.basis).sort()).toEqual([
      "base",
      "highReasoning",
      "premium",
      "roundBlocks",
    ]);
  });

  it.each([0, -1, -2, 1.5, 2.0000001, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects the round limit %s",
    (maxRounds) => {
      expect(() =>
        estimateRunCredits({ authorTier: "economy", criticTier: "economy", maxRounds }),
      ).toThrow(RunCreditEstimateError);
    },
  );
});

describe("resolveRunCreditTiers", () => {
  it("reads the tiers of a preset's exact pair", () => {
    for (const [presetId, expected] of [
      ["economy", ["economy", "economy"]],
      ["balanced", ["economy", "economy"]],
      ["standard", ["standard", "standard"]],
    ] as const) {
      const preset = getModelProfilePreset(presetId);
      expect(
        resolveRunCreditTiers({ modelProfiles: { author: preset.author, critic: preset.critic } }),
      ).toMatchObject({ status: "known", authorTier: expected[0], criticTier: expected[1] });
    }
  });

  it("finds a premium pair that no preset lists", () => {
    const result = resolveRunCreditTiers({
      modelProfiles: {
        author: { id: "premium-anthropic-author", version: 1 },
        critic: { id: "premium-openai-critic", version: 1 },
      },
    });
    expect(result).toEqual({
      status: "known",
      authorTier: "premium",
      criticTier: "premium",
    });
    if (result.status === "known") {
      expect(estimateRunCredits({ ...result, maxRounds: 3 }).credits).toBe(4);
    }
  });

  it("reads only a level chosen beyond the model's own defaults", () => {
    const result = resolveRunCreditTiers({
      modelProfiles: {
        author: { id: "economy-anthropic-author", version: 1, effort: "xhigh" },
        critic: { id: "balanced-openai-critic", version: 1 },
      },
    });
    expect(result).toEqual({
      status: "known",
      authorTier: "economy",
      criticTier: "economy",
      authorEffort: "xhigh",
    });
    if (result.status === "known") {
      expect(estimateRunCredits({ ...result, maxRounds: 2 }).credits).toBe(2);
    }
  });

  it("prices every preset at its tier, whatever level its writer runs at (#4136)", () => {
    for (const presetId of ["economy", "balanced", "standard", "balanced-anthropic"] as const) {
      const { author, critic } = getModelProfilePreset(presetId);
      const tiers = resolveRunCreditTiers({ modelProfiles: { author, critic } });
      expect(tiers.status).toBe("known");
      if (tiers.status === "known") {
        expect(estimateRunCredits({ ...tiers, maxRounds: 2 }).credits).toBe(1);
      }
    }
  });

  it("prices two versions of a writer that run alike the same (#4136)", () => {
    const critic = { id: "balanced-openai-critic", version: 1 };
    for (const [version, effort, credits] of [
      [6, undefined, 1],
      [6, "high", 1],
      [3, "high", 1],
      [6, "xhigh", 2],
    ] as const) {
      const author = {
        id: "economy-anthropic-author",
        version,
        ...(effort === undefined ? {} : { effort }),
      };
      const tiers = resolveRunCreditTiers({ modelProfiles: { author, critic } });
      if (tiers.status !== "known") throw new Error("the pair has a tier");
      expect(estimateRunCredits({ ...tiers, maxRounds: 2 }).credits).toBe(credits);
    }
  });

  it("reports an unregistered profile instead of guessing", () => {
    expect(
      resolveRunCreditTiers({
        modelProfiles: {
          author: { id: "economy-anthropic-author", version: 2 },
          critic: { id: "no-such-critic", version: 1 },
        },
      }),
    ).toEqual({ status: "unknown", role: "critic", reason: "unknown-profile" });
    expect(
      resolveRunCreditTiers({
        modelProfiles: {
          author: { id: "economy-anthropic-author", version: 99 },
          critic: { id: "economy-openai-critic", version: 1 },
        },
      }),
    ).toEqual({ status: "unknown", role: "author", reason: "unknown-profile" });
  });

  it("rejects a profile named for the wrong role", () => {
    expect(
      resolveRunCreditTiers({
        modelProfiles: {
          author: { id: "economy-openai-critic", version: 1 },
          critic: { id: "economy-openai-critic", version: 1 },
        },
      }),
    ).toEqual({ status: "unknown", role: "author", reason: "unknown-profile" });
  });

  it("uses the configured models when exactly one tier matches", () => {
    expect(
      resolveRunCreditTiers({
        configured: {
          author: { company: "anthropic", model: "claude-opus-5-5" },
          critic: { company: "openai", model: "gpt-6-astra" },
        },
      }),
    ).toEqual({ status: "known", authorTier: "standard", criticTier: "premium" });
  });

  it("lets a named pair override the configured models", () => {
    expect(
      resolveRunCreditTiers({
        modelProfiles: {
          author: { id: "premium-anthropic-author", version: 1 },
          critic: { id: "premium-openai-critic", version: 1 },
        },
        configured: {
          author: { company: "anthropic", model: "claude-haiku-5-5" },
          critic: { company: "openai", model: "gpt-6-luna" },
        },
      }),
    ).toMatchObject({ status: "known", authorTier: "premium", criticTier: "premium" });
  });

  it("reports a configured model no profile matches, or none at all", () => {
    expect(
      resolveRunCreditTiers({
        configured: {
          author: { company: "anthropic", model: "claude-opus-5-5" },
          critic: { company: "openai", model: "gpt-unlisted" },
        },
      }),
    ).toEqual({ status: "unknown", role: "critic", reason: "no-matching-profile" });
    expect(resolveRunCreditTiers({})).toEqual({
      status: "unknown",
      role: "author",
      reason: "no-matching-profile",
    });
  });

  it("reports a configured model whose profiles disagree on the tier", () => {
    const base = defaultModelProfileRegistry.resolve("economy-anthropic-author", 2, "author");
    const registry = createModelProfileRegistry([
      base,
      { ...base, id: "standard-same-model-author", tier: "standard" },
    ]);
    expect(
      resolveRunCreditTiers({
        registry,
        configured: {
          author: { company: base.provider, model: base.modelId },
          critic: { company: "openai", model: "gpt-6-luna" },
        },
      }),
    ).toEqual({ status: "unknown", role: "author", reason: "ambiguous-tier" });
  });
});
