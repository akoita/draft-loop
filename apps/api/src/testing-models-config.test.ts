import { describe, expect, it } from "vitest";

import { ApiConfigError } from "./config.js";
import { readTestingModels } from "./testing-models-config.js";

describe("readTestingModels", () => {
  it.each([undefined, "", " ", "off"])("hides the testing presets for %j", (value) => {
    expect(readTestingModels({ DRAFT_LOOP_TESTING_MODELS: value })).toBe(false);
  });

  it("offers them when on", () => {
    expect(readTestingModels({ DRAFT_LOOP_TESTING_MODELS: "on" })).toBe(true);
  });

  it("refuses any other value", () => {
    expect(() => readTestingModels({ DRAFT_LOOP_TESTING_MODELS: "true" })).toThrow(ApiConfigError);
  });
});
