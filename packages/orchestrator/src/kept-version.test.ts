import { createContextSnapshot, createWorkspace } from "@draft-loop/domain";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import {
  type AgentExecution,
  type AuthorRequest,
  type CheckedVersion,
  type Critique,
  createOrchestrationEngine,
  InMemoryRunStore,
  type RunBudget,
  revisionRefusal,
} from "./index.js";
import {
  earlierBestVersion,
  keptVersion,
  passedOverSnapshot,
  roundBefore,
  roundsUsed,
} from "./kept-version.js";

const checksum = "a".repeat(64);
const now = "2026-08-12T10:00:00.000Z";
const text = "TypeScript experience and clear technical communication.";

const context = createContextSnapshot({
  id: "context-1",
  workspaceId: "workspace-1",
  createdAt: "2026-08-12T09:00:00.000Z",
  jobDescription: "Build reliable local-first software.",
  requirements: [{ id: "requirement-1", text: "TypeScript experience", priority: "critical" }],
  candidateInstructions: "Use concise language.",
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
    { id: "source-1", path: "/local/resume.md", mediaType: "text/markdown", checksum },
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

/** The next draft as an author writes it: one version above the draft it revises. */
function draft(id: string, parent: DraftArtifact | null): DraftArtifact {
  return {
    schemaVersion: 1,
    id,
    version: (parent?.version ?? 0) + 1,
    parentVersionId: parent?.id ?? null,
    createdAt: now,
    language: "en",
    sections: [
      {
        id: "summary",
        title: "Summary",
        kind: "summary",
        order: 0,
        blocks: [{ id: "block", type: "paragraph", text, claimIds: ["claim"] }],
      },
    ],
    claims: [
      {
        id: "claim",
        text,
        sectionId: "summary",
        blockId: "block",
        substantive: true,
        status: "verified",
        evidence: [{ sourcePath: "/local/resume.md", sourceChecksum: checksum, excerpt: text }],
      },
    ],
    decisions: [],
  };
}

function execution<T>(output: T, provider: string, modelId: string): AgentExecution<T> {
  return {
    output,
    provider,
    modelId,
    providerRequestId: "request",
    outputChecksum: checksum,
    inputTokens: 10,
    outputTokens: 20,
    totalTokens: 30,
    estimatedUsd: 0.01,
    completedAt: now,
  };
}

/** A review whose critic raises `blocking[round - 1]` blocking findings, all new each round. */
function review(blocking: readonly number[], failsAtRound?: number) {
  const requests: AuthorRequest[] = [];
  const store = new InMemoryRunStore();
  const engine = createOrchestrationEngine({
    author: {
      execute: async (request) => {
        requests.push(request);
        return execution(
          draft(`draft-${request.round}`, request.currentArtifact),
          "anthropic",
          "author-test",
        );
      },
    },
    critic: {
      execute: async ({ round }) => {
        if (round === failsAtRound)
          throw Object.assign(new Error("refused"), { code: "permission", retryable: false });
        return execution<Critique>(
          {
            findings: Array.from({ length: blocking[round - 1] ?? 0 }, (_, index) => ({
              id: `finding-${round}-${index}`,
              code: `critic-${round}-${index}`,
              category: "coverage" as const,
              severity: "error" as const,
              message: `Finding ${index} of round ${round}.`,
            })),
          },
          "openai",
          "critic-test",
        );
      },
    },
    store,
    contextResolver: async () => context,
    now: () => now,
    autopilot: true,
  });
  const start = (budget: RunBudget) =>
    engine.start({
      runId: "run-1",
      workspace: createWorkspace("workspace-1"),
      context,
      budget,
    });
  return { engine, requests, start };
}

describe("a review ends on its best checked version", () => {
  it("keeps the earlier version when a later one has more blocking findings", async () => {
    const { engine, start } = review([1, 3]);
    const result = await start({ maxRounds: 2 });

    expect(result).toMatchObject({ state: "awaiting-approval", round: 1, bestVersion: null });
    expect(result.artifact?.id).toBe("draft-1");
    expect(result.findings.filter(({ severity }) => severity === "error")).toHaveLength(1);
    expect(keptVersion(result)).toEqual({
      version: 1,
      blockingFindings: 1,
      passedOverVersion: 2,
      passedOverBlockingFindings: 3,
    });
    expect(passedOverSnapshot(result)).toMatchObject({ round: 2, artifact: { id: "draft-2" } });
    // The final checks still say the review used its rounds.
    expect(result.readinessDecision?.stopReason).toBe("max-rounds");
    expect((await engine.events("run-1")).at(-1)?.details).toMatchObject({
      keptVersion: 1,
      passedOverVersion: 2,
    });
  });

  it.each([
    ["fewer", [3, 1]],
    ["as many", [2, 2]],
  ])("ends on the later version when it has %s blocking findings", async (_name, blocking) => {
    const result = await review(blocking).start({ maxRounds: 2 });
    expect(result).toMatchObject({ round: 2, artifact: { id: "draft-2" }, passedOver: null });
    expect(keptVersion(result)).toBeNull();
  });

  it("does not go back to a version that holds the same wrong fact", () => {
    const checked = (round: number, line: string, wrong: boolean): CheckedVersion => {
      const cv = draft(`draft-${round}`, null);
      const sections = cv.sections.map((section) => ({
        ...section,
        blocks: section.blocks.map((block) => ({ ...block, text: line })),
      }));
      const fault = {
        code: "wrong-fact",
        category: "factuality",
        severity: "error",
        message: "The team built it.",
        claimId: "claim",
      } as const;
      return {
        round,
        artifact: { ...cv, sections },
        findings: wrong ? [fault] : [],
        latestEvaluation: null,
        scoreHistory: [],
      };
    };
    const first = checked(1, "Built the parcel map.", false);
    const best = (later: CheckedVersion) => earlierBestVersion({ checkedVersion: first }, later);
    expect(best(checked(2, "Built the parcel map.", true))).toBeNull();
    expect(best(checked(2, "Built every map.", true))).toBe(first);
  });

  it("compares every round, not only the last two", async () => {
    const result = await review([1, 3, 2]).start({ maxRounds: 3 });
    expect(result.artifact?.id).toBe("draft-1");
    expect(result.passedOver).toMatchObject({ round: 3, keptRound: 1, usedRound: 3 });
  });

  it("counts the rounds already used, so no revision is offered past the limit", async () => {
    const { engine, start } = review([1, 3]);
    const result = await start({ maxRounds: 2 });
    expect(roundsUsed(result)).toBe(2);
    expect(revisionRefusal(result, now)).toBe("rounds");
    await expect(engine.requestRevision("run-1")).rejects.toThrow("Maximum round limit reached");
  });

  it("revises the kept version in a new round and never undoes what the candidate asked", async () => {
    const { engine, requests, start } = review([1, 3, 4]);
    // The cost limit ends the review with a round left.
    const first = await start({ maxRounds: 3, maxCostUsd: 0.05 });
    expect(first).toMatchObject({ round: 1, artifact: { id: "draft-1" } });
    expect(first.readinessDecision).not.toBeNull();

    const asked = await engine.requestRevision("run-1", { candidateDirection: "Shorter." });
    expect(asked).toMatchObject({ round: 3, comparesFromRound: 3, artifact: { id: "draft-1" } });
    expect(roundBefore(asked)).toBe(1);
    // What remains cannot pay for the round: the run rests on the kept version again.
    const rested = await engine.resume("run-1");
    expect(rested).toMatchObject({ state: "awaiting-approval", round: 1 });
    expect(keptVersion(rested)?.passedOverVersion).toBe(2);
    expect(requests).toHaveLength(2);
  });

  it("goes back to the best version when the newest one could not be checked", async () => {
    const { engine, start } = review([1, 3], 3);
    const failed = await start({ maxRounds: 4 });
    expect(failed).toMatchObject({ state: "provider-error", round: 3 });

    const returned = await engine.returnToCheckedVersion("run-1");
    expect(returned).toMatchObject({ round: 1, artifact: { id: "draft-1" } });
    expect(roundsUsed(returned)).toBe(3);

    // The next revision is a fresh round on the kept version, not the unchecked one again.
    const asked = await engine.requestRevision("run-1");
    expect(asked.round).toBe(4);
    const revised = await engine.resume("run-1");
    expect(revised).toMatchObject({
      state: "awaiting-approval",
      round: 4,
      artifact: { id: "draft-4", version: 3, parentVersionId: "draft-1" },
      passedOver: null,
    });
  });

  it("keeps the candidate's revision even when it has more blocking findings", async () => {
    const { engine, start } = review([1, 3, 0, 4], 3);
    await start({ maxRounds: 4 });
    await engine.returnToCheckedVersion("run-1");
    await engine.requestRevision("run-1");
    const revised = await engine.resume("run-1");
    expect(revised).toMatchObject({ round: 4, artifact: { id: "draft-4" }, bestVersion: null });
  });
});
