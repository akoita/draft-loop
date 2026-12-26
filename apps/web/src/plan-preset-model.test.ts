import { describe, expect, it } from "vitest";

import {
  applicationRunPair,
  planPresetChoice,
  testingPairReplacement,
} from "./plan-preset-model.js";

const catalog = [
  { company: "anthropic", model: "claude-haiku-5-5", tier: "economy" },
  { company: "anthropic", model: "claude-sonnet-5-5", tier: "standard" },
  { company: "openai", model: "gpt-6-luna", tier: "economy" },
  { company: "openai", model: "gpt-6.1-terra", tier: "standard" },
];

const standardPair = {
  author: { company: "anthropic", model: "claude-sonnet-5-5" },
  critic: { company: "openai", model: "gpt-6.1-terra" },
};

describe("the models a run of an application uses", () => {
  const profiles = catalog.map((model, index) => ({ ...model, id: `p${index}`, version: 2 }));
  const ref = (index: number, version = 2) => ({ id: `p${index}`, version });

  it("is the account's default until the application has a pair of its own", () => {
    expect(applicationRunPair(standardPair, null, profiles)).toEqual(standardPair);
  });

  it("follows the application's own pair, so a preset within the plan lifts the refusal", () => {
    const pair = applicationRunPair(standardPair, { author: ref(0), critic: ref(2) }, profiles);
    expect([pair.author.model, pair.critic.model]).toEqual(["claude-haiku-5-5", "gpt-6-luna"]);
    expect(planPresetChoice(pair, catalog, ["economy"])).toBeUndefined();
  });

  it("keeps the default for a side the catalog no longer lists", () => {
    const pair = applicationRunPair(standardPair, { author: ref(0, 9), critic: ref(2) }, profiles);
    expect(pair.author).toEqual(standardPair.author);
  });
});

describe("the presets offered when the pair is outside the plan (#2864)", () => {
  it("offers nothing when the plan's tiers are unknown or include the pair", () => {
    expect(planPresetChoice(standardPair, catalog, undefined)).toBeUndefined();
    expect(planPresetChoice(standardPair, catalog, ["economy", "standard"])).toBeUndefined();
  });

  it("offers only presets within an economy plan, the best one first", () => {
    const choice = planPresetChoice(standardPair, catalog, ["economy"]);
    expect(choice).toBeDefined();
    expect(choice?.presets.every(({ tiers }) => tiers?.every((tier) => tier === "economy"))).toBe(
      true,
    );
    expect(choice?.presets.map(({ id }) => id)).toContain(choice?.initialId);
  });

  it("treats a model the catalog does not know as outside the plan", () => {
    const unknown = { ...standardPair, critic: { company: "openai", model: "gpt-retired" } };
    expect(planPresetChoice(unknown, catalog, ["economy", "standard"])).toBeDefined();
  });
});

describe("the presets suggested over a testing-only pair (#4117)", () => {
  const models = [
    { company: "anthropic", model: "claude-haiku-5-5", tier: "economy", testingOnly: true },
    { company: "anthropic", model: "claude-sonnet-5-5", tier: "economy", testingOnly: false },
    { company: "openai", model: "gpt-6-luna", tier: "economy", testingOnly: true },
    { company: "openai", model: "gpt-6.1-terra", tier: "economy", testingOnly: false },
  ];
  const live = { models, presets: [{ id: "balanced" }] };
  const testingPair = {
    author: { company: "anthropic", model: "claude-haiku-5-5" },
    critic: { company: "openai", model: "gpt-6-luna" },
  };

  it("suggests the Balanced pair, on an economy-only plan too", () => {
    for (const tiers of [undefined, ["economy"]]) {
      const choice = testingPairReplacement(testingPair, live, tiers);
      expect(choice?.presets.map(({ id }) => id)).toEqual(["balanced"]);
      expect(choice?.initialId).toBe("balanced");
    }
  });

  it("suggests it when only the reviewer is testing-only, and nothing for a sound pair", () => {
    expect(
      testingPairReplacement({ ...standardPair, critic: testingPair.critic }, live, undefined),
    ).toBeDefined();
    expect(testingPairReplacement(standardPair, live, undefined)).toBeUndefined();
  });

  it("suggests nothing when the service offers no other preset", () => {
    expect(testingPairReplacement(testingPair, { models, presets: [] }, undefined)).toBeUndefined();
  });
});
