import { applicationReadinessStoppingDecisionSchema } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { settledFindingCheck } from "./consensus-stop.js";
import { findingIdentity } from "./finding-attribution.js";
import { buildApplicationReadinessStoppingDecision, type CritiqueFinding } from "./index.js";
import { artifact, context } from "./shared.test-support.js";

const draftedAt = "2026-08-12T10:00:01.200Z";

const factualError: CritiqueFinding = {
  id: "finding-1",
  code: "translation-fidelity",
  severity: "error",
  category: "factuality",
  message: "The claim says more than its source.",
  claimId: "claim-1",
} as CritiqueFinding;

function decide(
  critiqueFindings: readonly CritiqueFinding[],
  isSettledFinding?: ReturnType<typeof settledFindingCheck>,
) {
  return buildApplicationReadinessStoppingDecision({
    artifact: artifact(draftedAt),
    context,
    critiqueFindings,
    round: 1,
    budget: { maxRounds: 3 },
    priorScoreHistory: [],
    ...(isSettledFinding === undefined ? {} : { isSettledFinding }),
    createdAt: draftedAt,
  });
}

function accuracyOf(decision: ReturnType<typeof decide>) {
  return decision.report.evaluation.scores.find(({ dimension }) => dimension === "accuracy");
}

describe("accuracy in the approval check (#4164)", () => {
  it("lowers accuracy and still blocks on a critic's factual error", () => {
    const decision = decide([factualError]);

    expect(accuracyOf(decision)).toMatchObject({
      score: 0.65,
      rationale: "1 unresolved factual error",
    });
    expect(decision.applicationReady).toBe(false);
    expect(() => applicationReadinessStoppingDecisionSchema.parse(decision)).not.toThrow();
  });

  it("stays ready on a warning", () => {
    const decision = decide([{ ...factualError, severity: "warning" }]);

    expect(accuracyOf(decision)?.score).toBe(1);
    expect(decision.applicationReady).toBe(true);
  });

  it("leaves a rejected finding out of the score, and still blocks on it", () => {
    const draft = artifact(draftedAt);
    const evaluation = {
      blockingFindingRefs: [
        {
          identity: findingIdentity(
            { code: factualError.code, target: { kind: "claim", id: "claim-1" } },
            draft,
          ),
          findingId: "review-finding-1",
        },
      ],
    } as unknown as Parameters<typeof settledFindingCheck>[1];
    const check = (decision: string) =>
      settledFindingCheck(draft, evaluation, [{ findingId: "review-finding-1", decision }]);

    const rejected = decide([factualError], check("rejected"));
    expect(accuracyOf(rejected)?.score).toBe(1);
    expect(rejected.applicationReady).toBe(false);
    expect(accuracyOf(decide([factualError], check("accepted")))?.score).toBe(0.65);
  });
});
