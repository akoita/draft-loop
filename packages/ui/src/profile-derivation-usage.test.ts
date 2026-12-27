import { describe, expect, it } from "vitest";

import { profileDerivationUsageSummary } from "./profile-derivation-usage.js";

const usage = {
  calls: 3,
  failedCalls: 0,
  inputTokens: 50_000,
  outputTokens: 2_400,
  estimatedUsd: 0.08,
};

describe("profile derivation usage", () => {
  it("names the calls, tokens and cost in one line", () => {
    expect(profileDerivationUsageSummary(usage)).toBe(
      `3 model calls, ${(52_400).toLocaleString()} tokens, about $0.08.`,
    );
    expect(profileDerivationUsageSummary({ ...usage, failedCalls: 1, estimatedUsd: null })).toBe(
      `3 model calls (1 failed), ${(52_400).toLocaleString()} tokens; the cost is unknown for this model.`,
    );
  });
});
