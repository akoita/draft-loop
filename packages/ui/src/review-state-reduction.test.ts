import { describe, expect, it } from "vitest";
import { createFixtureReviewState, reduceReviewState } from "./model.js";

describe("reducing the review state locally", () => {
  it("clears provider failure details after local recovery or stop reduction", () => {
    const state = {
      ...createFixtureReviewState(),
      state: "provider-error" as const,
      providerFailure: {
        code: "timeout" as const,
        explanation: "The provider request timed out.",
        provider: "openai",
        model: "gpt-5",
        step: "critic" as const,
        role: "critic" as const,
        attempt: 1,
        maxAttempts: 3,
        retryAvailable: true,
        automaticRetry: false,
        retryNotBefore: null,
        availableActions: ["retry", "return-to-review", "stop"] as const,
        diagnostics: [],
      },
    };

    expect(reduceReviewState(state, { type: "recover-to-review" }).providerFailure).toBeNull();
    expect(reduceReviewState(state, { type: "stop" }).providerFailure).toBeNull();
  });
});
