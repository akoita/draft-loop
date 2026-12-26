import { CallCostBudgetError } from "@draft-loop/orchestrator";
import type { JsonObject, ModelRequest } from "@draft-loop/providers";
import { describe, expect, it } from "vitest";

import { assertFirstDraftAffordable, firstDraftFloorUsd } from "./first-draft-budget.js";

// Fictional prompt text only (#4121). Sizes follow a run with a large set of career evidence.
function call(
  company: string,
  modelId: string,
  role: "author" | "critic",
  characters: number,
  maxOutputTokens: number,
): ModelRequest<JsonObject> {
  return {
    model: { company, modelId, role },
    systemPrompt: "s",
    promptCache: { systemPrompt: "s", stableInputMembers: 1 },
    input: { evidence: "x".repeat(characters) },
    outputSchema: {},
    maxOutputTokens,
  } as unknown as ModelRequest<JsonObject>;
}
const plan = (characters: number, model = "claude-sonnet-5-5") =>
  call("anthropic", model, "author", characters, 64_000);
const review = (characters: number) =>
  call("openai", "gpt-6.1-terra", "critic", characters, 16_384);

describe("the least a run needs to reach its first draft (#4121)", () => {
  it("refuses a one-dollar limit on large evidence before anything is sent", () => {
    expect(() => assertFirstDraftAffordable(plan(650_000), review(400_000), 1)).toThrow(
      CallCostBudgetError,
    );
    expect(() => assertFirstDraftAffordable(plan(650_000), review(400_000), 1)).toThrow(
      /a plan and a first draft could cost up to \$1\.\d\d and \$1\.00 remains/u,
    );
  });

  it("lets the same run start with room, on short evidence, or with a cheaper writer", () => {
    expect(() => assertFirstDraftAffordable(plan(650_000), review(400_000), 4)).not.toThrow();
    expect(() => assertFirstDraftAffordable(plan(40_000), review(40_000), 1)).not.toThrow();
    expect(() =>
      assertFirstDraftAffordable(plan(650_000, "claude-haiku-5-5"), review(400_000), 1),
    ).not.toThrow();
  });

  it("estimates nothing for a model without a catalog price", () => {
    expect(firstDraftFloorUsd(plan(10, "unknown-model"), review(10))).toBeUndefined();
  });
});
