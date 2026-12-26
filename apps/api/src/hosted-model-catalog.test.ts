import { describe, expect, it } from "vitest";

import {
  hostedDefaultModelPair,
  hostedDefaultPresetFor,
  hostedDefaultPresetId,
} from "./hosted-model-catalog.js";

describe("the preset a new workspace starts on (#2864)", () => {
  it("keeps the hosted default when the plan allows it or names no tiers", () => {
    expect(hostedDefaultPresetFor(undefined)).toBe(hostedDefaultPresetId);
    expect(hostedDefaultPresetFor(["economy", "standard"])).toBe(hostedDefaultPresetId);
  });

  it("never starts a plan on a testing-only pair (#4117)", () => {
    expect(hostedDefaultPresetFor(["economy"])).toBe("balanced");
    expect(hostedDefaultModelPair(hostedDefaultPresetFor(["economy"]))).toEqual({
      author: { company: "anthropic", model: "claude-sonnet-5-5" },
      critic: { company: "openai", model: "gpt-6.1-terra" },
    });
  });
});
