import { isContentRetainedModel } from "@draft-loop/domain/content-retained-models";
import { describe, expect, it, vi } from "vitest";

import { createAnthropicApiClient } from "./hosted-routes.js";
import { readRetainedModels } from "./retained-models.js";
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
    expect(vertexClaudeModelIds.filter(isContentRetainedModel)).toEqual([]);
    expect(vertexClaudeModelIds).toContain("claude-sonnet-5-6");
  });

  it("calls it only where the deployment allows it", () => {
    const transport = vi.fn<typeof fetch>(async () => new Response("{}", { status: 400 }));
    const client = createAnthropicApiClient("synthetic-key", {
      fetch: transport,
      allowRetainedModels: true,
    });

    const call = client.messages.create({
      model: "claude-opus-5-6",
      max_tokens: 16,
      messages: [{ role: "user", content: "synthetic" }],
    });
    return expect(Promise.resolve(call))
      .rejects.toThrow()
      .then(() => expect(transport).toHaveBeenCalledOnce());
  });

  it("reads the switch strictly", () => {
    expect(readRetainedModels({})).toBe(false);
    expect(readRetainedModels({ DRAFT_LOOP_RETAINED_MODELS: "off" })).toBe(false);
    expect(readRetainedModels({ DRAFT_LOOP_RETAINED_MODELS: "on" })).toBe(true);
    expect(() => readRetainedModels({ DRAFT_LOOP_RETAINED_MODELS: "true" })).toThrow(RangeError);
  });
});
