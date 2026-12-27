import { describe, expect, it } from "vitest";
import {
  ModelProfileBridgeValidationError,
  parseModelProfileSupportResult,
  projectModelProfileSupport,
} from "./model-profile-bridge.js";

const apiKeyModes = { anthropic: "api-key", openai: "api-key" } as const;

function expectInvalid(operation: () => unknown): void {
  expect(operation).toThrow(ModelProfileBridgeValidationError);
}

describe("desktop model profile bridge projections", () => {
  it("rejects malformed support results and bounded-list violations", () => {
    const valid = projectModelProfileSupport("workspace-1", apiKeyModes);
    const invalidResults: unknown[] = [
      { ...valid, unexpected: true },
      { ...valid, authModes: { anthropic: "api-key", openai: "oauth" } },
      { ...valid, profiles: [] },
      {
        ...valid,
        profiles: [
          ...valid.profiles,
          { id: valid.profiles[0]?.id, version: valid.profiles[0]?.version, supported: true },
        ],
      },
      {
        ...valid,
        profiles: valid.profiles.map((profile) => ({ ...profile, ignored: true })),
      },
      {
        ...valid,
        profiles: Array.from({ length: 257 }, (_value, index) => ({
          id: `profile-${index}`,
          version: 1,
          supported: true,
        })),
      },
    ];

    for (const result of invalidResults) {
      expectInvalid(() => parseModelProfileSupportResult(result));
    }
  });
});
