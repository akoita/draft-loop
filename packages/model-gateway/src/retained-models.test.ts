import { describe, expect, it, vi } from "vitest";

import { createAnthropicApiClient } from "./hosted-routes.js";
import { isRetainedClaudeModel } from "./retained-models.js";
import { vertexClaudeModelIds } from "./vertex-models.js";

describe("models the provider keeps content for", () => {
  it("never calls Claude Opus 5.6 on the direct Claude API", () => {
    const transport = vi.fn<typeof fetch>();
    const client = createAnthropicApiClient("synthetic-key", { fetch: transport });

    expect(() =>
      client.messages.create({
        model: "claude-opus-5-6",
        max_tokens: 16,
        messages: [{ role: "user", content: "synthetic" }],
      }),
    ).toThrow(/keeps what is sent to this model for 30 days/u);
    expect(transport).not.toHaveBeenCalled();
  });

  it("lists none of them for Vertex AI, and keeps Claude Sonnet 5.6 available", () => {
    expect(vertexClaudeModelIds.filter(isRetainedClaudeModel)).toEqual([]);
    expect(vertexClaudeModelIds).toContain("claude-sonnet-5-6");
  });
});
