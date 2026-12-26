import { createContextSnapshot } from "@draft-loop/domain";
import {
  applicationReadinessStoppingDecisionSchema,
  type DraftArtifact,
} from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { settledFindingCheck } from "./consensus-stop.js";
import { findingIdentity } from "./finding-attribution.js";
import { buildApplicationReadinessStoppingDecision, type CritiqueFinding } from "./index.js";

const draftedAt = "2026-08-12T10:00:01.200Z";
const checksum = "a".repeat(64);
const text = "TypeScript experience and clear technical communication.";

const context = createContextSnapshot({
  id: "context-1",
  workspaceId: "workspace-1",
  createdAt: "2026-08-12T09:00:00.000Z",
  jobDescription: "Build reliable local-first software.",
  requirements: [
    { id: "requirement-1", text: "TypeScript experience", priority: "critical" },
    { id: "requirement-2", text: "Clear technical communication", priority: "high" },
  ],
  candidateInstructions: "Use concise, evidence-backed language.",
  language: "en",
  outputConstraints: { format: "markdown", maxWords: 800, requiredSections: ["Summary"] },
  truthfulnessPolicy: "Do not add unsupported claims.",
  readinessRubric: {
    relevance: 0.8,
    evidence: 0.8,
    accuracy: 0.8,
    differentiation: 0.8,
    clarity: 0.8,
    format: 0.8,
    credibility: 0.8,
  },
  evidenceManifest: [
    { id: "source-1", path: "/local/candidate/resume.md", mediaType: "text/markdown", checksum },
  ],
  modelConfiguration: {
    author: {
      company: "anthropic",
      modelId: "author-test",
      role: "author",
      promptTemplateVersion: "author-v1",
    },
    critic: {
      company: "openai",
      modelId: "critic-test",
      role: "critic",
      promptTemplateVersion: "critic-v1",
    },
    requireProviderDiversity: true,
  },
});

function artifact(createdAt: string): DraftArtifact {
  return {
    schemaVersion: 1,
    id: "artifact-1",
    version: 1,
    parentVersionId: null,
    createdAt,
    language: "en",
    sections: [
      {
        id: "summary-1",
        title: "Summary",
        kind: "summary",
        order: 0,
        blocks: [{ id: "summary-block-1", type: "paragraph", text, claimIds: ["claim-1"] }],
      },
    ],
    claims: [
      {
        id: "claim-1",
        text,
        sectionId: "summary-1",
        blockId: "summary-block-1",
        substantive: true,
        status: "verified",
        evidence: [
          { sourcePath: "/local/candidate/resume.md", sourceChecksum: checksum, excerpt: text },
        ],
      },
    ],
    decisions: [],
  };
}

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
