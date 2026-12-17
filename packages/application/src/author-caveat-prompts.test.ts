import { describe, expect, it } from "vitest";
import { createAuthorAdjudicationPrompt } from "./author-adjudication.js";
import { noUndercuttingCaveatInstructions } from "./author-caveat-prompts.js";

describe("writer v29 caveat rule (#3927)", () => {
  it("is stated from cli-author-v29 and never in a run that recorded v28", () => {
    expect(createAuthorAdjudicationPrompt("cli-author-v29", undefined).systemPrompt).toContain(
      noUndercuttingCaveatInstructions,
    );
    expect(createAuthorAdjudicationPrompt("cli-author-v28", undefined).systemPrompt).not.toContain(
      noUndercuttingCaveatInstructions,
    );
  });
});
