import { describe, expect, it } from "vitest";

import { redactText } from "./redaction.js";

describe("privacy guardrails", () => {
  it("redacts credential-shaped text without returning the original secret", () => {
    const result = redactText(
      "api_key=sk-test_1234567890123456 and Bearer abcdefghijklmnopqrstuvwxyz",
    );

    expect(result.redacted).toBe(true);
    expect(result.matchCount).toBe(2);
    expect(result.ruleIds).toEqual(["credential-assignment", "bearer-token"]);
    expect(result.value).not.toContain("sk-test_1234567890123456");
    expect(result.value).not.toContain("abcdefghijklmnopqrstuvwxyz");
  });
});
