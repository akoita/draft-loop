import { applicationModelProfilesSchema } from "@draft-loop/schemas/application";
import { describe, expect, it } from "vitest";
import type { ModelProfileReferences } from "./index.js";
import type { RunProviderAuthModeConfiguration } from "./model-profile-selection.js";
import { defaultModelProfileRegistry } from "./model-profiles.js";
import { RunModelProfileError, resolveRunModelProfiles } from "./run-model-profiles.js";

const apiKeyModes: RunProviderAuthModeConfiguration = { anthropic: "api-key", openai: "api-key" };

const resolvePair = (references: unknown, authModes: RunProviderAuthModeConfiguration) =>
  resolveRunModelProfiles(references, defaultModelProfileRegistry, authModes);

const writerHigh: ModelProfileReferences = {
  author: { id: "standard-anthropic-author", version: 1, effort: "high" },
  critic: { id: "standard-openai-critic", version: 2 },
};

describe("chosen reasoning levels", () => {
  describe("pair resolution", () => {
    it("uses a chosen level and keeps the other role's own level", () => {
      const pair = resolvePair(writerHigh, apiKeyModes);
      expect(pair.author).toMatchObject({ id: "standard-anthropic-author", version: 1 });
      expect(pair.author.runtime.effort).toBe("high");
      expect(pair.critic.runtime.effort).toBe("low");
    });

    it("can lower a level as well as raise it", () => {
      const pair = resolvePair(
        {
          author: { id: "standard-anthropic-author", version: 1, effort: "low" },
          critic: { id: "standard-openai-critic", version: 2, effort: "max" },
        },
        apiKeyModes,
      );
      expect([pair.author.runtime.effort, pair.critic.runtime.effort]).toEqual(["low", "max"]);
    });

    it.each([
      ["a level outside the choosable set", "none"],
      ["the profile-only default marker", "provider-default"],
      ["a non-string level", 3],
    ])("refuses %s", (_label, effort) => {
      expect(() =>
        resolvePair(
          { ...writerHigh, author: { id: "standard-anthropic-author", version: 1, effort } },
          apiKeyModes,
        ),
      ).toThrow(RunModelProfileError);
    });

    it("refuses a level a historical profile version does not allow", () => {
      expect(() =>
        resolvePair(
          {
            author: { id: "standard-anthropic-author", version: 1 },
            critic: { id: "standard-openai-critic", version: 1, effort: "high" },
          },
          apiKeyModes,
        ),
      ).toThrow(RunModelProfileError);
    });
  });

  it("lets an application's pair carry a level and refuses an unknown one", () => {
    expect(applicationModelProfilesSchema.safeParse(writerHigh).success).toBe(true);
    expect(
      applicationModelProfilesSchema.safeParse({
        ...writerHigh,
        critic: { id: "standard-openai-critic", version: 2, effort: "none" },
      }).success,
    ).toBe(false);
  });
});
