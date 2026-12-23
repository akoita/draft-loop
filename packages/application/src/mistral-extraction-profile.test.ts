import {
  mistral5FlashModelId,
  mistral5NanoModelId,
  mistralLarge4ModelId,
} from "@draft-loop/providers/model-identities";
import { describe, expect, it } from "vitest";
import {
  createMistralAuthorProfile,
  isMistralAuthorProfile,
} from "./mistral-development-profile.js";
import {
  createMistralExtractionProfile,
  isMistralExtractionProfile,
} from "./mistral-extraction-profile.js";

const modelIds = [mistral5FlashModelId, mistral5NanoModelId, mistralLarge4ModelId];

describe("Mistral extraction profile", () => {
  it("asks each model for low reasoning at version 3 and leaves its author profile unchanged", () => {
    for (const modelId of modelIds) {
      const profile = createMistralExtractionProfile(modelId);
      expect(profile).toMatchObject({
        id: "dev-mistral-extraction",
        version: 3,
        modelId,
        runtime: {
          effort: "low",
          maxOutputTokens: 32768,
          thinking: { mode: "provider-default" },
        },
      });
      expect(isMistralExtractionProfile(profile)).toBe(true);
      expect(isMistralAuthorProfile(profile)).toBe(false);
      expect(isMistralAuthorProfile(createMistralAuthorProfile(modelId))).toBe(true);
    }
    expect(createMistralAuthorProfile(mistral5FlashModelId).runtime.effort).toBe("high");
    expect(createMistralAuthorProfile(mistral5NanoModelId).runtime.effort).toBe("high");
    expect(createMistralAuthorProfile(mistralLarge4ModelId).runtime.effort).toBe(
      "provider-default",
    );
    expect(() => createMistralAuthorProfile("another-mistral-model")).toThrow();
  });

  it("recognizes only the exact low-reasoning version 3 profile", () => {
    const profile = createMistralExtractionProfile();
    expect(isMistralExtractionProfile(undefined)).toBe(false);
    for (const tampered of [
      { ...profile, version: 2 },
      { ...profile, id: "tampered-profile" },
      { ...profile, modelId: "another-mistral-model" },
      { ...profile, runtime: { ...profile.runtime, thinking: { mode: "disabled" } } },
      { ...profile, runtime: { ...profile.runtime, effort: "high" } },
      { ...profile, runtime: { ...profile.runtime, maxOutputTokens: 8192 } },
    ] as const) {
      expect(isMistralExtractionProfile(tampered)).toBe(false);
    }
  });
});
