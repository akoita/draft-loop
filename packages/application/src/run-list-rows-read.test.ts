import { describe, expect, it } from "vitest";

import { runListModels } from "./run-list-rows-read.js";

describe("run list models", () => {
  it("reads the author and critic of a recorded configuration", () => {
    expect(
      runListModels({
        author: {
          company: "anthropic",
          modelId: "claude-haiku",
          profile: { runtime: { effort: "low" } },
        },
        critic: {
          company: "openai",
          modelId: "gpt-luna",
          profile: { runtime: { effort: "loud" } },
        },
      }),
    ).toEqual({
      author: { company: "anthropic", modelId: "claude-haiku", effort: "low" },
      critic: { company: "openai", modelId: "gpt-luna" },
    });
  });

  it("reads no models from a missing or partial configuration", () => {
    expect(runListModels(null)).toBeUndefined();
    expect(
      runListModels({ author: { company: "anthropic", modelId: "claude-haiku" } }),
    ).toBeUndefined();
  });
});
