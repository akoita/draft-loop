import { describe, expect, it } from "vitest";

import { accuracyScore } from "./accuracy-score.js";
import type { ReadinessFinding } from "./index.js";

type Claims = Parameters<typeof accuracyScore>[0]["claims"];

function claims(...statuses: readonly ("verified" | "disputed")[]): { claims: Claims } {
  return {
    claims: statuses.map((status, index) => ({
      id: `claim-${index + 1}`,
      text: `Claim ${index + 1}`,
      sectionId: "section-1",
      blockId: "block-1",
      substantive: true,
      status,
      evidence: [],
    })),
  };
}

function finding(claimId?: string, overrides: Partial<ReadinessFinding> = {}): ReadinessFinding {
  return {
    code: "translation-fidelity",
    severity: "error",
    category: "factuality",
    message: "The claim says more than its source.",
    ...(claimId === undefined ? {} : { claimId }),
    ...overrides,
  };
}

const three = claims("verified", "verified", "verified");

describe("accuracyScore (#4164)", () => {
  it.each([
    ["a clean draft", three, [], 1, "no unresolved factual errors"],
    ["a warning", three, [finding("claim-1", { severity: "warning" })], 1, "no unresolved"],
    ["another category", three, [finding("claim-1", { category: "coverage" })], 1, "no unresolved"],
    ["one critic error", three, [finding("claim-1")], 0.65, "1 unresolved factual error"],
    [
      "three wrong claims",
      three,
      [finding("claim-1"), finding("claim-2"), finding("claim-3")],
      0,
      "3 unresolved factual errors",
    ],
    [
      "one claim reported by a check and the critic",
      three,
      [finding("claim-1"), finding("claim-1", { code: "unsupported-quantification" })],
      0.65,
      "1 unresolved factual error",
    ],
    ["a disputed claim", claims("disputed", "verified"), [], 0.75, "1 disputed claim"],
    [
      "a disputed claim that is also reported",
      claims("disputed", "verified"),
      [finding("claim-1")],
      0.65,
      "1 unresolved factual error",
    ],
    [
      "a disputed claim beside another wrong one",
      claims("disputed", "verified"),
      [finding("claim-2")],
      0.4,
      "1 unresolved factual error and 1 disputed claim",
    ],
    ["an error without a claim", three, [finding()], 0.65, "1 unresolved factual error"],
    [
      "two different errors without a claim",
      three,
      [finding(), finding(undefined, { message: "Another date is wrong." })],
      0.3,
      "2 unresolved factual errors",
    ],
  ] as const)("scores %s", (_, artifact, findings, score, rationale) => {
    const result = accuracyScore(artifact, findings);
    expect(result.score).toBeCloseTo(score);
    expect(result.rationale).toContain(rationale);
  });

  it("scores a draft without substantive claims at zero", () => {
    expect(accuracyScore({ claims: [] }, []).score).toBe(0);
  });
});
