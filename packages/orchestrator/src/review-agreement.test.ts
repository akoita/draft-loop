import { createContextSnapshot, createWorkspace } from "@draft-loop/domain";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import {
  type AgentExecution,
  type CriticRequest,
  type Critique,
  createOrchestrationEngine,
  InMemoryRunStore,
  type PointReply,
} from "./index.js";
import { reviewAgreement, rubricAfterVerdict } from "./review-agreement.js";

const checksum = "a".repeat(64);
const now = "2026-08-12T10:00:00.000Z";
const text = "TypeScript experience and clear technical communication.";

const contextWith = (priority: "critical" | "medium") =>
  createContextSnapshot({
    id: "context-1",
    workspaceId: "workspace-1",
    createdAt: "2026-08-12T09:00:00.000Z",
    jobDescription: "Build reliable local-first software.",
    requirements: [{ id: "requirement-1", text: "TypeScript experience", priority }],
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
const context = contextWith("critical");

/** The next draft as an author writes it: one version above the draft it revises. */
function draft(id: string, parent: DraftArtifact | null, words: string): DraftArtifact {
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
        blocks: [{ id: "block", type: "paragraph", text: words, claimIds: ["claim"] }],
      },
    ],
    claims: [
      {
        id: "claim",
        text: words,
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

/** Other words in each round, without a figure the evidence does not hold. */
const written = (round: number) => `${text} ${"abcde"[round - 1]}`;

type Findings = Critique["findings"];
const blocking = (message: string): Findings[number] => ({
  id: "point",
  code: "recruiter-weak-line",
  category: "quality",
  severity: "error",
  message,
  claimId: "claim",
});

/** A run whose critic gives a verdict on each round's findings, on what the writer writes for it. */
async function discussion(
  reviews: readonly Findings[],
  options: {
    readonly maxRounds?: number;
    readonly words?: (round: number) => string;
    readonly reply?: PointReply;
    readonly verdicts?: boolean;
    readonly priority?: "medium";
  } = {},
) {
  const context = contextWith(options.priority ?? "critical");
  const seen: CriticRequest[] = [];
  const engine = createOrchestrationEngine({
    author: {
      execute: async ({ round, currentArtifact }) => ({
        ...execution(
          draft(`draft-${round}`, currentArtifact, options.words?.(round) ?? written(round)),
          "anthropic",
          "author-test",
        ),
        ...(round === 1 || options.reply === undefined
          ? {}
          : { pointReplies: [{ ...options.reply, reason: `${options.reply.reason} (${round})` }] }),
      }),
    },
    critic: {
      execute: async (request) => {
        seen.push(request);
        const findings = reviews[request.round - 1] ?? [];
        return execution<Critique>(
          {
            findings,
            ...(options.verdicts === false
              ? {}
              : {
                  verdict: findings.some(({ severity }) => severity === "error")
                    ? "not-yet"
                    : "send",
                }),
          },
          "openai",
          "critic-test",
        );
      },
    },
    store: new InMemoryRunStore(),
    contextResolver: async () => context,
    now: () => now,
    autopilot: true,
  });
  const result = await engine.start({
    runId: "run-1",
    workspace: createWorkspace("workspace-1"),
    context,
    budget: { maxRounds: options.maxRounds ?? 5 },
  });
  return { result, seen };
}

describe("reviews that lead to an agreement", () => {
  it("goes on while a point is open, even the same one, and stops once the critic would send", async () => {
    const open = [blocking("Say who used it.")];
    const { result, seen } = await discussion([open, open, open, []]);
    expect(seen).toHaveLength(4);
    expect(result).toMatchObject({
      state: "awaiting-approval",
      round: 4,
      artifact: { id: "draft-4" },
      latestEvaluation: { stopReason: "consensus-ready" },
    });
  });

  it("lets the writer answer the advice of a first review that would send the CV", async () => {
    const advice = [{ ...blocking("Say who used it."), severity: "warning" as const }];
    const { result, seen } = await discussion([advice, advice, advice]);
    expect(seen).toHaveLength(2);
    expect(result).toMatchObject({
      state: "awaiting-approval",
      round: 2,
      artifact: { id: "draft-2" },
      latestEvaluation: { stopReason: "consensus-ready" },
    });

    const limited = await discussion([advice], { maxRounds: 1 });
    expect(limited.result).toMatchObject({ round: 1, artifact: { id: "draft-1" } });
  });

  it("keeps the version the critic would send when the answer to its advice spoils it", async () => {
    const advice = [{ ...blocking("Say who used it."), severity: "warning" as const }];
    const { result } = await discussion([advice, [blocking("This line is wrong now.")]], {
      maxRounds: 2,
    });
    expect(result).toMatchObject({ state: "awaiting-approval", artifact: { id: "draft-1" } });
  });

  it("stops at the round limit with the open points left for the person", async () => {
    const open = [blocking("Say who used it.")];
    const { result, seen } = await discussion([open, open, open], { maxRounds: 3 });
    expect(seen).toHaveLength(3);
    expect(result).toMatchObject({ state: "awaiting-approval", round: 3 });
    expect(result.findings).toContainEqual(expect.objectContaining(open[0]));
  });

  it("stops when a round changed no word and the critic still would not send", async () => {
    const open = [blocking("Say who used it.")];
    const { result, seen } = await discussion([open, open, open], { words: () => text });
    expect(seen).toHaveLength(2);
    expect(result).toMatchObject({ state: "awaiting-approval", round: 2 });
  });

  it("lets the person approve a CV the critic would send, whatever share of the job it covers", async () => {
    // The requirement is not matched word for word, which a round without a verdict answers.
    const { result, seen } = await discussion([[]], {
      words: () => "Clear communication.",
      priority: "medium",
    });
    expect(seen).toHaveLength(1);
    expect(result).toMatchObject({
      state: "awaiting-approval",
      latestEvaluation: { ready: true, stopReason: "consensus-ready" },
      readinessDecision: { applicationReady: true, blockers: [] },
    });
  });

  it("keeps the share of the job a CV covers as a check until the critic would send it", () => {
    const { readinessRubric } = context;
    expect(rubricAfterVerdict(readinessRubric, "send")).toEqual({
      ...readinessRubric,
      relevance: 0,
    });
    expect(rubricAfterVerdict(readinessRubric, "not-yet")).toBe(readinessRubric);
    expect(rubricAfterVerdict(readinessRubric, undefined)).toBe(readinessRubric);
  });

  it("asks for no rewrite of a gap no evidence can fill", () => {
    const run = {
      runId: "run-1",
      contextSnapshotId: "context-1",
      round: 1,
      executionHistory: [],
      artifact: null,
    };
    const outcome = (...codes: string[]) =>
      reviewAgreement(
        "send",
        run,
        codes.map((code) => ({ code, severity: "error" })),
      )?.outcome;
    expect(outcome()).toBe("agreed");
    expect(outcome("uncovered-requirement")).toBe("gaps-only");
    expect(outcome("uncovered-requirement", "contact-details-missing")).toBe("open");
  });

  it("gives each review the points made before, the answers and the CV they were made on", async () => {
    const reply = {
      point: "Say who used it.",
      from: "writer",
      done: false,
      reason: "The evidence does not say.",
    } as const;
    const asked = [blocking("Say who used it.")];
    const { seen } = await discussion([asked, asked, []], { reply });
    expect(seen[0]?.earlierReviews).toBeUndefined();
    expect(seen[1]?.earlierReviews).toMatchObject({
      artifact: { id: "draft-1" },
      points: [
        {
          round: 1,
          problem: "Say who used it.",
          blocking: true,
          line: written(1),
          reply: { ...reply, reason: "The evidence does not say. (2)" },
        },
      ],
    });
  });

  it("leaves a critic without a verdict as it was", async () => {
    const open = [blocking("Say who used it.")];
    const { seen } = await discussion([open, open, open], { verdicts: false });
    expect(seen).toHaveLength(2);
    expect(seen[1]?.earlierReviews).toBeUndefined();
  });
});
