import { describe, expect, it } from "vitest";

import {
  isTestingOnlyModel,
  isTestingOnlyPreset,
  listModelProfilePresets,
} from "./model-profile-catalog.js";

describe("testing-only models (#4117)", () => {
  it("marks the economy and development presets, and no other", () => {
    expect(
      listModelProfilePresets()
        .filter(isTestingOnlyPreset)
        .map(({ id }) => id),
    ).toEqual([
      "economy",
      "development-glm",
      "development-gemini",
      "development-mistral",
      "development-mistral-nano",
    ]);
  });

  it("names exact models, so a newer version is offered until it is measured", () => {
    expect(isTestingOnlyModel("claude-haiku-5-5")).toBe(true);
    expect(isTestingOnlyModel("gpt-6-luna")).toBe(true);
    expect(isTestingOnlyModel("claude-sonnet-5-5")).toBe(false);
    expect(isTestingOnlyModel("gpt-6.1-terra")).toBe(false);
  });
});
