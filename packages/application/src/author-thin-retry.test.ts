import { describe, expect, it } from "vitest";

import { thinDraftCode, thinRetryFindings } from "./author-thin-retry.js";

function proposal(blocksPerSection: readonly number[]) {
  return { sections: blocksPerSection.map((count) => ({ blocks: Array.from({ length: count }) })) };
}

function artifact(blocksPerSection: readonly number[]) {
  return { sections: blocksPerSection.map((count) => ({ blocks: Array.from({ length: count }) })) };
}

describe("thin retry findings", () => {
  it("blocks a retry draft that keeps less than half of the rejected proposal's blocks", () => {
    const findings = thinRetryFindings(proposal([2, 10, 6, 4]), artifact([1, 1, 3]));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ code: thinDraftCode, severity: "error" });
    expect(findings[0]?.message).toContain("5 of the 22 blocks");
  });

  it("accepts a retry of comparable size", () => {
    expect(thinRetryFindings(proposal([2, 10, 6, 4]), artifact([2, 8, 4]))).toEqual([]);
  });

  it("skips a small or unreadable rejected proposal", () => {
    expect(thinRetryFindings(proposal([2, 3]), artifact([1]))).toEqual([]);
    expect(thinRetryFindings("not a proposal", artifact([1]))).toEqual([]);
  });
});
