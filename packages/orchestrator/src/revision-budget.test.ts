import { createContextSnapshot, createWorkspace } from "@draft-loop/domain";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it, vi } from "vitest";

import {
  type AgentExecution,
  type Critique,
  createOrchestrationEngine,
  hasCompletedIndependentCritique,
  InMemoryRunStore,
} from "./index.js";
import { costliestRoundUsd, revisionBudgetReason, revisionRoundUsd } from "./revision-budget.js";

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

function execution<T>(output: T, provider: string, modelId: string): AgentExecution<T> {
  return {
    output,
    provider,
    modelId,
    providerRequestId: `${provider}-request-1`,
    outputChecksum: checksum,
    inputTokens: 10,
    outputTokens: 20,
    totalTokens: 30,
    estimatedUsd: 0.01,
    completedAt: new Date().toISOString(),
  };
}

function harness() {
  const store = new InMemoryRunStore();
  const authorCalls = vi.fn(async () =>
    execution(artifact("2026-08-12T10:00:00.000Z"), "anthropic", "author-test"),
  );
  const engine = createOrchestrationEngine({
    author: { execute: authorCalls },
    critic: {
      execute: async () => execution<Critique>({ findings: [] }, "openai", "critic-test"),
    },
    store,
    contextResolver: async () => context,
    now: () => "2026-08-12T10:00:00.000Z",
  });
  return { engine, authorCalls };
}

const start = (maxCostUsd: number) => ({
  runId: "run-1",
  workspace: createWorkspace("workspace-1"),
  context,
  budget: { maxRounds: 3, maxCostUsd },
});

describe("a revision only when its critique fits the budget (#3683)", () => {
  const record = (round: number, step: string, estimatedUsd: number | null, status = "completed") =>
    ({ runId: "run-1", round, step, status, estimatedUsd }) as never;

  it("prices a revision as a rewrite, not as the first draft (#4295)", () => {
    const snapshot = {
      runId: "run-1",
      budget: { maxRounds: 3, maxCostUsd: 2.5 },
      totalCostUsd: 1.4,
      executionHistory: [record(1, "author", 1.2), record(1, "critic", 0.2)],
    };
    expect(costliestRoundUsd(snapshot)).toBeCloseTo(1.4, 9);
    expect(revisionRoundUsd(snapshot)).toBeCloseTo(1, 9);
    // $1.10 is left: less than the first round cost, and enough for a rewrite.
    expect(revisionBudgetReason(snapshot)).toBeUndefined();
    expect(revisionBudgetReason({ ...snapshot, totalCostUsd: 1.6 })).toContain(
      "could cost about $1.00 and $0.90 remains",
    );
    expect(
      revisionBudgetReason({ ...snapshot, budget: { maxRounds: 3 }, totalCostUsd: 99 }),
    ).toBeUndefined();
    expect(revisionBudgetReason({ ...snapshot, executionHistory: [] })).toBeUndefined();
  });

  it("goes by a later round that cost more", () => {
    const executionHistory = [
      record(1, "author", 0.3),
      record(1, "critic", 0.1),
      record(2, "revision", 0.5),
      record(2, "critic", 0.1),
      record(2, "critic", 5, "failed"),
    ];
    const snapshot = { runId: "run-1", budget: { maxRounds: 3 }, totalCostUsd: 1 };
    expect(revisionRoundUsd({ ...snapshot, executionHistory })).toBeCloseTo(0.6, 9);
  });

  it("keeps the checked version at approval instead of a revision it cannot check", async () => {
    const { engine, authorCalls } = harness();
    const first = await engine.start(start(0.03));
    expect(first.state).toBe("awaiting-approval");
    expect(first.totalCostUsd).toBeCloseTo(0.02, 9);

    await engine.requestRevision("run-1");
    const kept = await engine.resume("run-1");

    expect(authorCalls).toHaveBeenCalledTimes(1);
    expect(kept.state).toBe("awaiting-approval");
    expect(kept.round).toBe(1);
    expect(kept.artifact?.version).toBe(1);
    expect(hasCompletedIndependentCritique(kept)).toBe(true);
    const events = await engine.events("run-1");
    expect(events.find((event) => event.type === "budget.exhausted")?.details).toMatchObject({
      kept: "checked-version",
    });
    expect((await engine.approve("run-1")).state).toBe("approved");
  });

  it("starts the revision when a revision and its critique still fit", async () => {
    const { engine, authorCalls } = harness();
    await engine.start(start(1));

    await engine.requestRevision("run-1");
    await engine.resume("run-1");

    expect(authorCalls).toHaveBeenCalledTimes(2);
  });
});
