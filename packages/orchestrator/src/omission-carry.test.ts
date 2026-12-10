import { createContextSnapshot, createWorkspace } from "@draft-loop/domain";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import {
  type AgentExecution,
  type Critique,
  type CritiqueFinding,
  createOrchestrationEngine,
  InMemoryRunStore,
} from "./index.js";
import { blockingOmissions, withCarriedOmissionBlocking } from "./omission-carry.js";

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

function artifact(createdAt: string, version = 1): DraftArtifact {
  return {
    schemaVersion: 1,
    id: `artifact-${version}`,
    version,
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

function omission(chunkId: string, severity: "error" | "warning"): CritiqueFinding {
  return {
    id: `finding-${chunkId}`,
    code: "coverage-omitted-accomplishment",
    category: "coverage",
    severity,
    message: `The CV left out "Work from ${chunkId}" (${chunkId}, Engineer; serves Delivery). Move: Add it.`,
  };
}

const severities = (findings: readonly { readonly message: string; readonly severity: string }[]) =>
  Object.fromEntries(
    findings
      .filter(({ message }) => message.startsWith("The CV left out"))
      .map(({ message, severity }) => [/\((chunk-\w+),/u.exec(message)?.[1], severity]),
  );

/** An engine whose critic answers each critique with the next of these finding lists. */
function harness(critiques: readonly (readonly CritiqueFinding[])[]) {
  const store = new InMemoryRunStore();
  let drafts = 0;
  let asked = 0;
  const engine = createOrchestrationEngine({
    author: {
      execute: async () => {
        drafts += 1;
        return execution(artifact("2026-08-12T10:00:00.000Z", drafts), "anthropic", "author-test");
      },
    },
    critic: {
      execute: async () => {
        const findings = critiques[asked] ?? [];
        asked += 1;
        return execution<Critique>({ findings }, "openai", "critic-test");
      },
    },
    store,
    contextResolver: async () => context,
    now: () => "2026-08-12T10:00:00.000Z",
  });
  return { engine };
}

const start = {
  runId: "run-1",
  workspace: createWorkspace("workspace-1"),
  context,
  budget: { maxRounds: 3 },
};

describe("omissions that block after a run's first critique (#3758)", () => {
  it("leaves a run's first critique as the critic returned it", async () => {
    const { engine } = harness([[omission("chunk-a", "error"), omission("chunk-b", "warning")]]);

    const checked = await engine.start(start);

    expect(severities(checked.findings)).toEqual({ "chunk-a": "error", "chunk-b": "warning" });
  });

  it("blocks a later round only on the omissions that blocked before", async () => {
    const { engine } = harness([
      [omission("chunk-a", "error"), omission("chunk-b", "error"), omission("chunk-c", "warning")],
      // The revision answered chunk-b. The check now lists chunk-a later, as a warning, and
      // opens with two omissions the first round never blocked on.
      [omission("chunk-c", "error"), omission("chunk-d", "error"), omission("chunk-a", "warning")],
    ]);
    await engine.start(start);
    await engine.requestRevision("run-1");

    const second = await engine.resume("run-1");

    expect(second.round).toBe(2);
    expect(severities(second.findings)).toEqual({
      "chunk-c": "warning",
      "chunk-d": "warning",
      "chunk-a": "error",
    });
    const recorded = second.executionHistory.findLast(({ step }) => step === "critic")?.output as
      | Critique
      | undefined;
    expect(severities(recorded?.findings ?? [])).toEqual(severities(second.findings));
  });

  it("ends a revision that answered every blocking omission with none blocking", async () => {
    const { engine } = harness([
      [omission("chunk-a", "error")],
      [omission("chunk-b", "error"), omission("chunk-c", "error")],
    ]);
    await engine.start(start);
    await engine.requestRevision("run-1");

    const second = await engine.resume("run-1");

    expect(second.findings.filter(({ severity }) => severity === "error")).toEqual([]);
  });

  it("keeps every other finding and a free-form omission as they are", () => {
    const other: CritiqueFinding = {
      id: "finding-1",
      code: "factuality-unsupported-claim",
      category: "factuality",
      severity: "error",
      message: "The claim has no evidence.",
    };
    const freeForm: CritiqueFinding = {
      ...omission("chunk-z", "error"),
      message: "The CV leaves out the migration.",
    };
    const answer = execution<Critique>({ findings: [other, freeForm] }, "openai", "critic-test");

    expect(withCarriedOmissionBlocking(answer, [])).toBe(answer);
    expect(withCarriedOmissionBlocking(answer, undefined)).toBe(answer);
    expect([
      ...blockingOmissions([omission("chunk-a", "error"), omission("chunk-b", "warning")]).keys(),
    ]).toEqual(["chunk-a"]);
  });

  it("carries an omission of a chunk only when it is the same accomplishment (#3760)", () => {
    const stated = (reference: string, accomplishment: string): CritiqueFinding => ({
      ...omission("chunk-a", "error"),
      id: `finding-${accomplishment}`,
      message: `The CV left out "${accomplishment}" (${reference}, Engineer; serves Delivery). Move: Add it.`,
    });
    const before = [
      stated(
        "chunk-a",
        "Schema revalidation on every call, runtime drift quarantine and attestations",
      ),
      stated("ledger:entry-1 chunk-b", "Led the migration of forty services"),
    ];
    const answer = execution<Critique>(
      {
        findings: [
          stated(
            "chunk-a",
            "Reproducible evaluation harness over public malicious and benign samples",
          ),
          stated("chunk-a", "Runtime drift quarantine with schema revalidation on each call"),
          stated("ledger:entry-1 chunk-b", "Moved forty services to the new platform"),
          stated("ledger:entry-2 chunk-b", "Led the migration of forty services"),
        ],
      },
      "openai",
      "critic-test",
    );

    const carried = withCarriedOmissionBlocking(answer, before);

    expect(carried.output.findings.map(({ severity }) => severity)).toEqual([
      "warning",
      "error",
      "error",
      "warning",
    ]);
  });
});
