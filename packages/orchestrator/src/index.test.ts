import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type ContextSnapshot, createContextSnapshot, createWorkspace } from "@draft-loop/domain";
import { buildIndependentReadinessReport } from "@draft-loop/evaluations";
import type { DraftArtifact } from "@draft-loop/schemas";
import {
  type IndependentReadinessReport,
  independentReadinessReportSchema,
  readinessDimensions,
} from "@draft-loop/schemas";
import {
  type JsonValue,
  openSqliteStorage,
  type RunSnapshotRecordInput,
} from "@draft-loop/storage";
import { describe, expect, it, vi } from "vitest";

import {
  type AgentExecution,
  type AuthorRequest,
  budgetBeforeExtras,
  CallCostBudgetError,
  type CoverageJudgementPlan,
  type CoverageJudgementPlanner,
  type Critique,
  createMemoryRunTracer,
  createOrchestrationEngine,
  createStorageRunStore,
  type ExecutionRecord,
  extraRoundOffer,
  extraRoundReservationId,
  hasCompletedIndependentCritique,
  InMemoryRunStore,
  type RunSnapshot,
  type RunTracer,
  reservedRunId,
  resolveSnapshotPayload,
} from "./index.js";

const timestamp = "2026-08-12T10:00:00.000Z";
const checksum = "a".repeat(64);
const writingPolicyTermRuleId = `writing-policy-${"a".repeat(24)}`;
const writingPolicyCharacterRuleId = `writing-policy-${"b".repeat(24)}`;

function context(writingPolicy?: ContextSnapshot["writingPolicy"]): ContextSnapshot {
  return createContextSnapshot({
    id: "context-1",
    workspaceId: "workspace-1",
    createdAt: timestamp,
    jobDescription: "Build reliable local-first software.",
    requirements: [
      { id: "requirement-1", text: "TypeScript experience", priority: "critical" },
      { id: "requirement-2", text: "Clear technical communication", priority: "high" },
    ],
    candidateInstructions: "Use concise, evidence-backed language.",
    language: "en",
    outputConstraints: {
      format: "markdown",
      maxWords: 800,
      requiredSections: ["Summary", "Experience"],
    },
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
      {
        id: "source-1",
        path: "/local/candidate/resume.md",
        mediaType: "text/markdown",
        checksum,
      },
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
    ...(writingPolicy === undefined ? {} : { writingPolicy }),
  });
}

function artifact(version = 1): DraftArtifact {
  const claimId = `claim-${version}`;
  const summaryBlockId = `summary-block-${version}`;
  const experienceBlockId = `experience-block-${version}`;
  const summarySectionId = `summary-${version}`;
  const experienceSectionId = `experience-${version}`;
  return {
    schemaVersion: 1,
    id: `artifact-${version}`,
    version,
    parentVersionId: version === 1 ? null : `artifact-${version - 1}`,
    createdAt: timestamp,
    language: "en",
    sections: [
      {
        id: summarySectionId,
        title: "Summary",
        kind: "summary",
        order: 0,
        blocks: [
          {
            id: summaryBlockId,
            type: "paragraph",
            text: "TypeScript experience and clear technical communication.",
            claimIds: [claimId],
          },
        ],
      },
      {
        id: experienceSectionId,
        title: "Experience",
        kind: "experience",
        order: 1,
        blocks: [
          {
            id: experienceBlockId,
            type: "bullet",
            text: "Built local-first TypeScript software with clear technical communication.",
            claimIds: [],
          },
        ],
      },
    ],
    claims: [
      {
        id: claimId,
        text: "TypeScript experience and clear technical communication.",
        sectionId: summarySectionId,
        blockId: summaryBlockId,
        substantive: true,
        status: "verified",
        evidence: [
          {
            sourcePath: "/local/candidate/resume.md",
            sourceChecksum: checksum,
            excerpt: "TypeScript experience and clear technical communication.",
          },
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
    completedAt: timestamp,
  };
}

function critiqueExecution(overrides: Partial<ExecutionRecord> = {}): ExecutionRecord {
  return {
    ...execution({ findings: [] }, "openai", "critic-test"),
    id: "run-1:1:critic:attempt:1",
    runId: "run-1",
    contextSnapshotId: "context-1",
    round: 1,
    step: "critic",
    status: "completed",
    ...overrides,
  };
}

function engineFixture(
  options: {
    readonly author?: (request: unknown) => Promise<AgentExecution<DraftArtifact>>;
    readonly critic?: (request: unknown) => Promise<AgentExecution<Critique>>;
    readonly store?: InMemoryRunStore;
    readonly now?: () => string;
    readonly coverageJudgement?: CoverageJudgementPlanner;
    readonly tracer?: RunTracer;
    readonly retrieval?: {
      readonly queryEvidence: (
        query: string,
        options?: { readonly workspaceId?: string; readonly limit?: number },
      ) => Promise<readonly unknown[]>;
    };
  } = {},
) {
  const store = options.store ?? new InMemoryRunStore();
  const author = vi.fn(
    options.author ?? (async () => execution(artifact(), "anthropic", "author-test")),
  );
  const critic = vi.fn(
    options.critic ?? (async () => execution({ findings: [] }, "openai", "critic-test")),
  );
  const engine = createOrchestrationEngine({
    author: { execute: author },
    critic: { execute: critic },
    store,
    now: options.now ?? (() => timestamp),
    ...(options.coverageJudgement ? { coverageJudgement: options.coverageJudgement } : {}),
    ...(options.retrieval ? { retrieval: options.retrieval as never } : {}),
    ...(options.tracer ? { tracer: options.tracer } : {}),
  });
  return { engine, author, critic, store };
}

class FailOnRunSnapshotSaveStore extends InMemoryRunStore {
  public saveCalls = 0;
  public failOnSaveCall = Number.POSITIVE_INFINITY;

  public override async saveRun(snapshot: RunSnapshot): Promise<void> {
    this.saveCalls += 1;
    if (this.saveCalls === this.failOnSaveCall) {
      throw new Error("synthetic second run snapshot save failure");
    }
    await super.saveRun(snapshot);
  }
}

function adjudicationReport(): IndependentReadinessReport {
  return independentReadinessReportSchema.parse(
    buildIndependentReadinessReport({
      metadata: {
        contextSnapshotId: "context-1",
        artifact: { id: "artifact-1", version: 1 },
        createdAt: timestamp,
      },
      summary: "A bounded readiness report for the source artifact.",
      independentReview: {
        authorLineage: "anthropic:author-test",
        criticLineage: "openai:critic-test",
        lineagesDistinct: true,
        required: true,
      },
      inputAssessment: { status: "complete", missingInputs: [] as string[] },
      evaluation: {
        scores: readinessDimensions.map((dimension) => ({
          dimension,
          score: 0.8,
          rationale: `Score rationale for ${dimension}.`,
        })),
        thresholdResults: readinessDimensions.map((dimension) => ({
          dimension,
          score: 0.8,
          threshold: 0.7,
          meets: true,
        })),
        meetsRubric: true,
      },
      deterministicFindings: [],
      criticFindings: [],
    }),
  );
}

function request(
  overrides: Partial<Parameters<ReturnType<typeof engineFixture>["engine"]["start"]>[0]> = {},
) {
  return {
    runId: "run-1",
    workspace: createWorkspace("workspace-1"),
    context: context(),
    budget: { maxRounds: 3 },
    ...overrides,
  };
}

function pausedSnapshot(): RunSnapshot {
  return {
    schemaVersion: 1,
    runId: "run-1",
    workspaceId: "workspace-1",
    contextSnapshotId: "context-1",
    state: "drafting",
    round: 1,
    currentStep: "author",
    budget: { maxRounds: 3 },
    artifact: null,
    findings: [],
    latestEvaluation: null,
    scoreHistory: [],
    executionHistory: [],
    totalCostUsd: 0,
    approval: "pending",
    startedAt: timestamp,
    updatedAt: timestamp,
    lastError: null,
  };
}

describe("durable orchestration", () => {
  it("only recognizes a completed current-round critic with a structured output", () => {
    const base = {
      runId: "run-1",
      contextSnapshotId: "context-1",
      round: 1,
      executionHistory: [critiqueExecution()],
    } satisfies Pick<RunSnapshot, "runId" | "contextSnapshotId" | "round" | "executionHistory">;

    expect(hasCompletedIndependentCritique(base)).toBe(true);
    const { output: ignoredOutput, ...missingOutput } = critiqueExecution();
    void ignoredOutput;
    const invalidExecutions: ExecutionRecord[] = [
      critiqueExecution({ status: "failed" }),
      critiqueExecution({ round: 2 }),
      critiqueExecution({ contextSnapshotId: "context-old" }),
      critiqueExecution({ step: "author" }),
      missingOutput,
    ];
    for (const execution of invalidExecutions) {
      expect(
        hasCompletedIndependentCritique({
          ...base,
          executionHistory: [execution],
        }),
      ).toBe(false);
    }
  });

  it("persists a run identity before invoking either agent", async () => {
    const { engine, author, critic } = engineFixture();

    const begun = await engine.begin(request());

    expect(begun).toMatchObject({
      runId: "run-1",
      state: "drafting",
      currentStep: "author",
      artifact: null,
    });
    expect(author).not.toHaveBeenCalled();
    expect(critic).not.toHaveBeenCalled();
    expect((await engine.events("run-1")).map((event) => event.type)).toEqual(["run.created"]);

    const controller = new AbortController();
    const completed = await engine.resume("run-1", {
      context: context(),
      signal: controller.signal,
    });
    expect(completed.state).toBe("awaiting-approval");
    expect(author).toHaveBeenCalledOnce();
    expect(critic).toHaveBeenCalledOnce();
    expect(author.mock.calls[0]?.[0]).toMatchObject({ signal: controller.signal });
    expect(critic.mock.calls[0]?.[0]).toMatchObject({ signal: controller.signal });
  });

  it("carries structured writing-policy findings through a critic resume", async () => {
    const policy = {
      content: "Structured policy",
      checksum,
      version: "sha256:structured01",
      rules: [
        {
          id: writingPolicyTermRuleId,
          kind: "forbidden-term" as const,
          term: "TypeScript",
          caseSensitive: false,
          wholeWord: true,
        },
        {
          id: writingPolicyCharacterRuleId,
          kind: "forbidden-characters" as const,
          characters: "—",
        },
      ],
    };
    const policyContext = context(policy);
    const drafted = artifact();
    const summaryBlock = drafted.sections[0]?.blocks[0];
    const experienceBlock = drafted.sections[1]?.blocks[0];
    const summaryClaim = drafted.claims[0];
    if (summaryBlock === undefined || experienceBlock === undefined || summaryClaim === undefined) {
      throw new Error("the artifact fixture is incomplete");
    }
    const draftedText = "TypeScript experience — TypeScript.";
    summaryBlock.text = draftedText;
    experienceBlock.text = "Built local-first software with clear communication.";
    summaryClaim.text = draftedText;
    let criticAttempts = 0;
    const { engine } = engineFixture({
      author: async () => execution(drafted, "anthropic", "author-test"),
      critic: async () => {
        criticAttempts += 1;
        if (criticAttempts === 1) {
          throw Object.assign(new Error("temporary critic failure"), { code: "timeout" });
        }
        return execution({ findings: [] }, "openai", "critic-test");
      },
    });

    const begun = await engine.begin(request({ context: policyContext }));
    const failed = await engine.resume("run-1", { context: policyContext });
    expect(begun.state).toBe("drafting");
    expect(failed.state).toBe("provider-error");
    expect(failed.findings.map((finding) => finding.code)).toEqual([
      "writing-policy-forbidden-term",
      "writing-policy-forbidden-character",
      "writing-policy-forbidden-term",
      // The fixture CV has no header (#1862).
      "missing-cv-header",
    ]);
    expect(failed.findings[0]).toMatchObject({
      sectionId: "summary-1",
      blockId: "summary-block-1",
      ruleId: writingPolicyTermRuleId,
      location: { start: 0, end: 10, line: 1, column: 1 },
    });

    const resumed = await engine.resume("run-1", { context: policyContext });
    expect(resumed.state).toBe("awaiting-approval");
    expect(resumed.findings).toEqual(failed.findings);
    expect(criticAttempts).toBe(2);
  });

  it("records an aborted provider step as a content-free cancellation", async () => {
    const controller = new AbortController();
    const { engine } = engineFixture({
      author: async () => {
        throw controller.signal.reason;
      },
    });
    await engine.begin(request());
    controller.abort(new DOMException("private cancellation reason", "AbortError"));

    const cancelled = await engine.resume("run-1", {
      context: context(),
      signal: controller.signal,
    });

    expect(cancelled).toMatchObject({
      state: "provider-error",
      lastError: { code: "cancelled", retryable: false, step: "author" },
    });
    expect(JSON.stringify(cancelled)).not.toContain("private cancellation reason");
  });

  it("runs author and critic steps, then requires explicit approval", async () => {
    const { engine, author, critic } = engineFixture();

    const result = await engine.start(request());

    expect(result.state).toBe("awaiting-approval");
    expect(result.latestEvaluation?.ready).toBe(true);
    expect(result.executionHistory).toHaveLength(2);
    expect(author).toHaveBeenCalledOnce();
    expect(critic).toHaveBeenCalledOnce();
    expect(
      result.executionHistory.every((execution) => execution.contextSnapshotId === "context-1"),
    ).toBe(true);
    const approved = await engine.approve("run-1");
    expect(approved).toMatchObject({
      state: "approved",
      approval: "approved",
      readinessDecision: {
        applicationReady: true,
        humanApprovalRequired: true,
        artifact: { id: "artifact-1", version: 1 },
        report: { artifact: { id: "artifact-1", version: 1 } },
      },
      approvedArtifact: {
        id: "artifact-1",
        version: 1,
        checksum: expect.stringMatching(/^[a-f0-9]{64}$/u),
      },
    });
    expect(approved.readinessDecision?.humanApprovalRequired).toBe(true);
    expect((await engine.markExported("run-1")).state).toBe("exported");
    expect((await engine.markExported("run-1")).state).toBe("exported");
    expect((await engine.events("run-1")).map((event) => event.type)).toEqual(
      expect.arrayContaining([
        "run.created",
        "step.completed",
        "state.changed",
        "user.approved",
        "user.exported",
      ]),
    );
  });

  it("adds author output findings to the draft findings the critic receives", async () => {
    const warning = {
      code: "ungrounded-author-content-dropped",
      category: "evidence",
      severity: "warning",
      message: "1 draft block was removed because it could not be matched to the cited evidence.",
    } as const;
    const { engine, critic } = engineFixture({
      author: async () => ({
        ...execution(artifact(), "anthropic", "author-test"),
        outputFindings: [warning],
      }),
    });

    const result = await engine.start(request());

    expect(critic).toHaveBeenCalledWith(
      expect.objectContaining({ deterministicFindings: expect.arrayContaining([warning]) }),
    );
    expect(result.findings).toEqual(expect.arrayContaining([warning]));
  });

  it("persists a blocked approval decision and clears it when revision is requested", async () => {
    const unsupported = artifact();
    const claim = unsupported.claims[0];
    if (claim === undefined) throw new Error("the artifact fixture is incomplete");
    claim.evidence = [];
    const { engine, store } = engineFixture({
      author: async () => execution(unsupported, "anthropic", "author-test"),
    });

    const arrived = await engine.start(request());
    // The run carries the final checks on arriving at approval, before any approval attempt.
    expect(arrived.state).toBe("awaiting-approval");
    expect(arrived.readinessDecision).toMatchObject({
      applicationReady: false,
      blockers: expect.arrayContaining([
        expect.objectContaining({ code: "deterministic-error", checkCode: "unsupported-claim" }),
      ]),
    });
    await expect(engine.approve("run-1")).rejects.toThrow(/not application-ready/i);
    const blocked = await store.loadRun("run-1");
    expect(blocked?.state).toBe("awaiting-approval");
    expect(blocked?.approval).toBe("pending");
    expect(blocked?.readinessDecision).toMatchObject({
      applicationReady: false,
      humanApprovalRequired: true,
      blockers: expect.arrayContaining([
        expect.objectContaining({ code: "deterministic-error", checkCode: "unsupported-claim" }),
      ]),
    });
    expect(blocked?.approvedArtifact).toBeNull();

    const revision = await engine.requestRevision("run-1");
    expect(revision.readinessDecision).toBeNull();
    expect(revision.approvedArtifact).toBeNull();
  });

  it("approves and exports past failing final checks only with a recorded reason", async () => {
    const unsupported = artifact();
    const claim = unsupported.claims[0];
    if (claim === undefined) throw new Error("the artifact fixture is incomplete");
    claim.evidence = [];
    const { engine, store } = engineFixture({
      author: async () => execution(unsupported, "anthropic", "author-test"),
    });

    await engine.start(request());
    await expect(engine.approve("run-1", { readinessOverrideRationale: "   " })).rejects.toThrow(
      /reason is required/i,
    );
    expect((await store.loadRun("run-1"))?.state).toBe("awaiting-approval");

    const approved = await engine.approve("run-1", {
      readinessOverrideRationale: "  Checked the claim against my own records.  ",
    });
    expect(approved).toMatchObject({ state: "approved", approval: "approved" });
    expect(approved.readinessDecision?.applicationReady).toBe(false);
    expect(approved.approvedArtifact?.readinessOverride).toEqual({
      rationale: "Checked the claim against my own records.",
      blockers: approved.readinessDecision?.blockers.map((blocker) => blocker.code),
      createdAt: approved.updatedAt,
    });
    const approvedEvent = (await engine.events("run-1")).find(
      (event) => event.type === "user.approved",
    );
    expect(approvedEvent?.details).toEqual({ readinessOverride: true });
    expect((await engine.markExported("run-1")).state).toBe("exported");
  });

  it("refuses export when an override does not match the stored blockers", async () => {
    const unsupported = artifact();
    const claim = unsupported.claims[0];
    if (claim === undefined) throw new Error("the artifact fixture is incomplete");
    claim.evidence = [];
    const { engine, store } = engineFixture({
      author: async () => execution(unsupported, "anthropic", "author-test"),
    });
    await engine.start(request());
    const approved = await engine.approve("run-1", { readinessOverrideRationale: "Reviewed." });
    const binding = approved.approvedArtifact;
    if (binding === null || binding === undefined || binding.readinessOverride === undefined) {
      throw new Error("the override binding is missing");
    }
    await store.saveRun({
      ...approved,
      approvedArtifact: {
        ...binding,
        readinessOverride: { ...binding.readinessOverride, blockers: ["report-error"] },
      },
    });

    await expect(engine.markExported("run-1")).rejects.toThrow(/not application-ready/i);
  });

  it("ignores an override reason when final checks pass", async () => {
    const { engine } = engineFixture();
    await engine.start(request());

    const approved = await engine.approve("run-1", { readinessOverrideRationale: "Not needed." });

    expect(approved.readinessDecision?.applicationReady).toBe(true);
    expect(approved.approvedArtifact?.readinessOverride).toBeUndefined();
  });

  it("rejects exporting content that no longer matches the approved binding", async () => {
    const { engine, store } = engineFixture();
    await engine.start(request());
    const approved = await engine.approve("run-1");
    if (approved.artifact === null) throw new Error("the approved artifact is missing");
    await store.saveRun({
      ...approved,
      artifact: { ...approved.artifact, language: "fr" },
    });

    await expect(engine.markExported("run-1")).rejects.toThrow(/exactly match/i);
  });

  it("allows a reviewed snapshot to request a revision", async () => {
    const { engine } = engineFixture();

    const reviewed = await engine.start(request());
    const revision = await engine.requestRevision("run-1");

    expect(reviewed.state).toBe("awaiting-approval");
    expect(revision).toMatchObject({
      state: "revising",
      approval: "rejected",
      round: 2,
      currentStep: "revision",
    });
  });

  it("keeps the last reviewed round intact when the configured round limit is reached", async () => {
    const { engine, store } = engineFixture();

    const reviewed = await engine.start(request({ budget: { maxRounds: 1 } }));

    await expect(engine.requestRevision("run-1")).rejects.toThrow(
      /maximum round limit reached \(1\)/i,
    );
    expect(await store.loadRun("run-1")).toEqual(reviewed);
  });

  it("recovers an empty over-limit round to the preceding fully reviewed round", async () => {
    const { engine, store } = engineFixture();
    await engine.start(request({ budget: { maxRounds: 2 } }));
    await engine.requestRevision("run-1");
    const reviewedRoundTwo = await engine.resume("run-1", { context: context() });
    await store.saveRun({
      ...reviewedRoundTwo,
      state: "awaiting-approval",
      round: 3,
      currentStep: null,
      lastError: null,
    });

    const recovered = await engine.recoverRoundBudget("run-1");

    expect(recovered).toMatchObject({ state: "awaiting-approval", round: 2, approval: "pending" });
    expect(hasCompletedIndependentCritique(recovered)).toBe(true);
    expect((await engine.events("run-1")).map((event) => event.type)).toContain(
      "user.round-budget-recovered",
    );
  });

  it("refuses round-limit recovery after any work occurred in the extra round", async () => {
    const store = new InMemoryRunStore();
    await store.saveRun({
      ...pausedSnapshot(),
      state: "awaiting-approval",
      round: 4,
      budget: { maxRounds: 3 },
      currentStep: null,
      artifact: artifact(),
      executionHistory: [
        critiqueExecution({ round: 3, id: "run-1:3:critic:attempt:1" }),
        critiqueExecution({ round: 4, id: "run-1:4:critic:attempt:1", status: "failed" }),
      ],
    });
    const { engine } = engineFixture({ store });

    await expect(engine.recoverRoundBudget("run-1")).rejects.toThrow(/not eligible/i);
  });

  it("rejects invalid or cross-workspace context before invoking an agent", async () => {
    const { engine, author, critic } = engineFixture();
    const mismatched = createContextSnapshot({
      ...context(),
      id: "context-other",
      workspaceId: "workspace-other",
    });

    await expect(engine.start(request({ context: mismatched }))).rejects.toThrow(
      /must belong to the requested workspace/i,
    );
    expect(author).not.toHaveBeenCalled();
    expect(critic).not.toHaveBeenCalled();

    const invalid = { ...context(), requirements: [] } as unknown as ContextSnapshot;
    await expect(engine.start(request({ context: invalid }))).rejects.toThrow(
      /requirements: at least one normalized job requirement/i,
    );
    expect(author).not.toHaveBeenCalled();
    expect(critic).not.toHaveBeenCalled();
  });

  it("persists failed attempts and retries with a new execution id", async () => {
    let attempts = 0;
    const authorRequests: unknown[] = [];
    const { engine, author } = engineFixture({
      author: async (request) => {
        authorRequests.push(request);
        attempts += 1;
        if (attempts === 1) {
          const error = new Error("temporary provider failure") as Error & {
            code: string;
            diagnostics: readonly { code: string; path: string }[];
          };
          error.code = "timeout";
          error.diagnostics = [
            { code: "invalid_type", path: "sections.0.blocks.0" },
            { code: "invalid_type", path: "sections.0.blocks.1" },
            { code: "invalid_type", path: "sections.0.blocks.2" },
            { code: "invalid_type", path: "sections.0.blocks.3" },
            { code: "invalid_type", path: "sections.0.blocks.4" },
            { code: "invalid_type", path: "sections.0.blocks.5" },
            { code: "invalid_type", path: "sections.0.blocks.6" },
            { code: "invalid_type", path: "sections.0.blocks.7" },
            { code: "unsafe", path: "candidate secret text!" },
          ];
          throw error;
        }
        return execution(artifact(), "anthropic", "author-test");
      },
    });

    const failed = await engine.start(request());
    expect(failed.state).toBe("provider-error");
    expect(failed.executionHistory).toHaveLength(1);
    expect(failed.executionHistory[0]).toMatchObject({
      status: "failed",
      provider: "anthropic",
      modelId: "author-test",
      attempt: 1,
      maxAttempts: 3,
      retryable: true,
    });
    expect(failed.lastError).toMatchObject({
      code: "timeout",
      provider: "anthropic",
      modelId: "author-test",
      step: "author",
      attempt: 1,
      maxAttempts: 3,
      retryable: true,
      diagnostics: [
        { code: "invalid_type", path: "sections.0.blocks.0" },
        { code: "invalid_type", path: "sections.0.blocks.1" },
        { code: "invalid_type", path: "sections.0.blocks.2" },
        { code: "invalid_type", path: "sections.0.blocks.3" },
        { code: "invalid_type", path: "sections.0.blocks.4" },
        { code: "invalid_type", path: "sections.0.blocks.5" },
        { code: "invalid_type", path: "sections.0.blocks.6" },
        { code: "invalid_type", path: "sections.0.blocks.7" },
      ],
    });

    const resumed = await engine.resume("run-1", { context: context() });
    expect(resumed.state).toBe("awaiting-approval");
    expect(author).toHaveBeenCalledTimes(2);
    expect(resumed.executionHistory.map((item) => item.id)).toEqual(
      expect.arrayContaining(["run-1:1:author:attempt:1", "run-1:1:author:attempt:2"]),
    );
    expect(authorRequests[0]).not.toHaveProperty("retryFeedback");
    expect((authorRequests[1] as { retryFeedback?: unknown }).retryFeedback).toEqual({
      failureCode: "timeout",
      diagnostics: [
        { code: "invalid_type", path: "sections.0.blocks.0" },
        { code: "invalid_type", path: "sections.0.blocks.1" },
        { code: "invalid_type", path: "sections.0.blocks.2" },
        { code: "invalid_type", path: "sections.0.blocks.3" },
        { code: "invalid_type", path: "sections.0.blocks.4" },
        { code: "invalid_type", path: "sections.0.blocks.5" },
        { code: "invalid_type", path: "sections.0.blocks.6" },
        { code: "invalid_type", path: "sections.0.blocks.7" },
      ],
    });
    expect(JSON.stringify(authorRequests[1])).not.toContain("candidate secret text");
    expect(JSON.stringify(resumed)).not.toContain("retryFeedback");
    expect((await engine.events("run-1")).map((event) => event.type)).toContain("provider.failed");
  });

  it("retries the first output-token budget failure automatically with concise feedback", async () => {
    let attempts = 0;
    const authorRequests: unknown[] = [];
    const { engine, author } = engineFixture({
      author: async (request) => {
        authorRequests.push(request);
        attempts += 1;
        if (attempts === 1) {
          throw Object.assign(new Error("private provider output-token details"), {
            code: "invalid-response",
            retryable: false,
            failureStage: "output-token-budget-exceeded",
            diagnostics: [{ code: "output_token_limit_reached", path: "response" }],
          });
        }
        return execution(artifact(), "anthropic", "author-test");
      },
    });

    const completed = await engine.start(request());

    expect(completed.state).toBe("awaiting-approval");
    expect(author).toHaveBeenCalledTimes(2);
    expect(authorRequests[0]).not.toHaveProperty("retryFeedback");
    expect(authorRequests[1]).toMatchObject({
      retryFeedback: {
        failureCode: "invalid-response",
        failureStage: "output-token-budget-exceeded",
        diagnostics: [{ code: "output_token_limit_reached", path: "response" }],
      },
    });
    expect(completed.executionHistory).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ step: "author", status: "failed", attempt: 1 }),
        expect.objectContaining({ step: "author", status: "completed", attempt: 2 }),
      ]),
    );
    expect(JSON.stringify(completed)).not.toContain("private provider output-token details");
  });

  it("traces a run as content-free spans per advance, attempt and retrieval (#1102)", async () => {
    const tracer = createMemoryRunTracer();
    let attempts = 0;
    const { engine } = engineFixture({
      tracer,
      retrieval: {
        queryEvidence: async () =>
          ["source-a", "source-a", "source-b"].map((sourceId, ordinal) => ({
            id: `chunk-${ordinal}`,
            workspaceId: "workspace-1",
            sourceId,
            ordinal,
            lineStart: 1,
            lineEnd: 2,
            checksum: `sha256:${ordinal}`,
            text: "candidate secret text",
            rank: ordinal + 1,
          })),
      },
      author: async () => {
        attempts += 1;
        if (attempts === 1) {
          throw Object.assign(new Error("candidate secret text"), {
            code: "invalid-response",
            retryable: false,
            failureStage: "output-token-budget-exceeded",
            diagnostics: [{ code: "max_tokens", path: "stop_reason" }],
          });
        }
        return execution(artifact(attempts), "anthropic", "author-test");
      },
    });

    await engine.start(request());
    await engine.requestRevision("run-1");
    await engine.resume("run-1", { context: context() });

    const tree = tracer.spans().map(({ id, parentId, name, attributes, status }) => ({
      id,
      parentId,
      name,
      step: attributes["draftloop.step"],
      attempt: attributes["draftloop.attempt"],
      status,
    }));
    const agents = tree.filter((span) => span.name === "invoke_agent");
    expect(agents.map(({ step, attempt, status }) => [step, attempt, status])).toEqual([
      ["author", 1, "error"],
      ["author", 2, "ok"],
      ["critic", 1, "ok"],
      ["revision", 1, "ok"],
      ["critic", 1, "ok"],
    ]);
    const workflows = tree.filter((span) => span.name === "invoke_workflow");
    expect(workflows).toHaveLength(2);
    expect(workflows.every((span) => span.parentId === null && span.status === "ok")).toBe(true);
    expect(agents.every((span) => workflows.some((w) => w.id === span.parentId))).toBe(true);
    const retrievals = tree.filter((span) => span.name === "retrieve_evidence");
    expect(retrievals.map((span) => agents.some((a) => a.id === span.parentId))).toEqual(
      agents.map(() => true),
    );

    const failed = tracer.spans().find((span) => span.status === "error");
    expect(failed?.attributes).toMatchObject({
      "error.type": "invalid-response",
      "draftloop.failure_stage": "output-token-budget-exceeded",
      "draftloop.failure_reason": "max_tokens",
    });
    expect(
      tracer
        .spans()
        .filter((span) => span.name === "retrieve_evidence")
        .map((span) => [
          span.attributes["draftloop.retrieved_chunks"],
          span.attributes["draftloop.retrieved_sources"],
        ]),
    ).toContainEqual([3, 2]);
    const completed = tracer
      .spans()
      .find((span) => span.attributes["draftloop.step"] === "author" && span.status === "ok");
    expect(completed?.attributes).toMatchObject({
      "gen_ai.provider.name": "anthropic",
      "gen_ai.request.model": "author-test",
      "gen_ai.usage.input_tokens": 10,
      "gen_ai.usage.output_tokens": 20,
      "draftloop.estimated_usd": 0.01,
    });
    expect(JSON.stringify(tracer.spans())).not.toContain("candidate secret text");
  });

  it("normalizes and persists a repeated output-token budget failure for a safe retry", async () => {
    let attempts = 0;
    const authorRequests: unknown[] = [];
    const { engine, author, store } = engineFixture({
      author: async (request) => {
        authorRequests.push(request);
        attempts += 1;
        if (attempts <= 2) {
          throw Object.assign(new Error("private provider output-token details"), {
            code: "invalid-response",
            retryable: false,
            failureStage: "output-token-budget-exceeded",
            diagnostics: [{ code: "output_token_budget_exceeded", path: "usage.outputTokens" }],
          });
        }
        return execution(artifact(), "anthropic", "author-test");
      },
    });

    const failed = await engine.start(request());
    expect(author).toHaveBeenCalledTimes(2);
    expect(failed).toMatchObject({
      state: "provider-error",
      currentStep: "author",
      lastError: {
        code: "invalid-response",
        message: "The provider request failed. You can retry safely.",
        attempt: 2,
        maxAttempts: 3,
        retryable: true,
        failureStage: "output-token-budget-exceeded",
        failureReason: "output-token-budget-exceeded",
        diagnostics: [{ code: "output_token_budget_exceeded", path: "usage.outputTokens" }],
      },
    });
    expect(JSON.stringify(failed)).not.toContain("private provider output-token details");
    expect(await store.loadRun("run-1")).toEqual(failed);

    const recovered = await engine.resume("run-1", { context: context() });

    expect(recovered.state).toBe("awaiting-approval");
    expect(author).toHaveBeenCalledTimes(3);
    expect(authorRequests[2]).toMatchObject({
      retryFeedback: {
        failureCode: "invalid-response",
        failureStage: "output-token-budget-exceeded",
        diagnostics: [{ code: "output_token_budget_exceeded", path: "usage.outputTokens" }],
      },
    });
    expect(JSON.stringify(recovered)).not.toContain("private provider output-token details");
  });

  it("retries a failed critic without rerunning the author", async () => {
    const savedArtifact = artifact();
    let criticAttempts = 0;
    const criticRequests: unknown[] = [];
    const { engine, author, critic } = engineFixture({
      author: async () => execution(savedArtifact, "anthropic", "author-test"),
      critic: async (request) => {
        criticRequests.push(request);
        criticAttempts += 1;
        if (criticAttempts === 1) {
          throw Object.assign(new Error("temporary critic failure"), { code: "timeout" });
        }
        return execution({ findings: [] }, "openai", "critic-test");
      },
    });

    const failed = await engine.start(request());
    const recovered = await engine.resume("run-1", { context: context() });

    expect(failed).toMatchObject({ state: "provider-error", round: 1, currentStep: "critic" });
    expect(recovered).toMatchObject({
      state: "awaiting-approval",
      round: 1,
      contextSnapshotId: "context-1",
      artifact: savedArtifact,
    });
    expect(recovered.executionHistory).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ step: "author", status: "completed" }),
        expect.objectContaining({ step: "critic", status: "failed", attempt: 1 }),
        expect.objectContaining({ step: "critic", status: "completed", attempt: 2 }),
      ]),
    );
    expect(author).toHaveBeenCalledOnce();
    expect(critic).toHaveBeenCalledTimes(2);
    expect(criticRequests[0]).not.toHaveProperty("retryFeedback");
    expect(criticRequests[1]).not.toHaveProperty("retryFeedback");
  });

  it("passes retry feedback to exactly the next revision author attempt", async () => {
    let authorAttempts = 0;
    const authorRequests: unknown[] = [];
    const { engine, author, critic } = engineFixture({
      author: async (request) => {
        authorRequests.push(request);
        authorAttempts += 1;
        if (authorAttempts === 2) {
          throw Object.assign(new Error("private revision failure"), {
            code: "invalid-response",
            retryable: true,
            diagnostics: [
              { code: "custom", path: "sections.0.blocks.0.claims.0.evidenceChunkIds.0" },
            ],
          });
        }
        return execution(artifact(), "anthropic", "author-test");
      },
    });

    const initial = await engine.start(request());
    expect(initial.state).toBe("awaiting-approval");
    const revision = await engine.requestRevision("run-1");
    expect(revision).toMatchObject({ state: "revising", currentStep: "revision", round: 2 });

    const failed = await engine.resume("run-1", { context: context() });
    expect(failed).toMatchObject({ state: "provider-error", currentStep: "revision" });
    const recovered = await engine.resume("run-1", { context: context() });

    expect(recovered.state).toBe("awaiting-approval");
    expect(author).toHaveBeenCalledTimes(3);
    expect(authorRequests[0]).not.toHaveProperty("retryFeedback");
    expect(authorRequests[1]).not.toHaveProperty("retryFeedback");
    expect(authorRequests[2]).toMatchObject({
      retryFeedback: {
        failureCode: "invalid-response",
        diagnostics: [{ code: "custom", path: "sections.0.blocks.0.claims.0.evidenceChunkIds.0" }],
      },
    });
    expect(critic).toHaveBeenCalledTimes(2);
    for (const [criticRequest] of critic.mock.calls) {
      expect(criticRequest).not.toHaveProperty("retryFeedback");
    }
  });

  it("allows a bounded retry when a provider response fails local validation", async () => {
    let attempts = 0;
    const { engine, author } = engineFixture({
      author: async () => {
        attempts += 1;
        if (attempts === 1) {
          throw Object.assign(new Error("private invalid response"), {
            code: "invalid-response",
            retryable: true,
            diagnostics: [
              { code: "custom", path: "sections.0.blocks.0.claims.0.evidenceChunkIds.0" },
            ],
          });
        }
        return execution(artifact(), "anthropic", "author-test");
      },
    });

    const failed = await engine.start(request());
    expect(failed.lastError).toMatchObject({
      code: "invalid-response",
      attempt: 1,
      maxAttempts: 3,
      retryable: true,
      diagnostics: [{ code: "custom", path: "sections.0.blocks.0.claims.0.evidenceChunkIds.0" }],
    });
    expect(JSON.stringify(failed)).not.toContain("private invalid response");

    const resumed = await engine.resume("run-1", { context: context() });
    expect(resumed.state).toBe("awaiting-approval");
    expect(author).toHaveBeenCalledTimes(2);
  });

  it("uses all three structured correction families to accept the next author attempt", async () => {
    const expectedKinds = [
      "factual-claim-text",
      "invalid-evidence-reference",
      "uncovered-substantive-text",
    ];
    const hasActionableCorrections = (request: Pick<AuthorRequest, "retryFeedback">): boolean => {
      const corrections = request.retryFeedback?.corrections;
      return (
        corrections?.map(({ kind }) => kind).join(",") === expectedKinds.join(",") &&
        corrections.every(({ instruction }) => instruction !== "corrupted")
      );
    };
    let attempts = 0;
    const authorRequests: AuthorRequest[] = [];
    const { engine, author } = engineFixture({
      author: async (request) => {
        const authorRequest = request as AuthorRequest;
        authorRequests.push(authorRequest);
        attempts += 1;
        if (attempts === 1) {
          throw Object.assign(new Error("private rejected proposal"), {
            code: "invalid-response",
            retryable: true,
            failureStage: "factual-invariant-rejection",
            diagnostics: [
              {
                code: "factual_invariant_violation",
                path: "sections.0.blocks.0.claims.0.text",
              },
              {
                code: "custom",
                path: "sections.0.blocks.1.claims.0.evidenceChunkIds.0",
              },
              { code: "substantive_text_uncovered", path: "sections.0.blocks.2.text" },
            ],
          });
        }
        if (!hasActionableCorrections(authorRequest)) {
          throw Object.assign(new Error("structured correction feedback required"), {
            code: "invalid-response",
            retryable: true,
          });
        }
        return execution(artifact(), "anthropic", "author-test");
      },
    });

    const failed = await engine.start(request());
    expect(failed).toMatchObject({
      state: "provider-error",
      lastError: {
        diagnostics: [
          { code: "factual_invariant_violation" },
          { code: "custom" },
          { code: "substantive_text_uncovered" },
        ],
      },
    });

    const recovered = await engine.resume("run-1", { context: context() });
    expect(recovered.state).toBe("awaiting-approval");
    expect(author).toHaveBeenCalledTimes(2);
    expect(authorRequests[1]?.retryFeedback?.corrections).toEqual([
      expect.objectContaining({ kind: "factual-claim-text" }),
      expect.objectContaining({ kind: "invalid-evidence-reference" }),
      expect.objectContaining({ kind: "uncovered-substantive-text" }),
    ]);
    expect(hasActionableCorrections({})).toBe(false);
    expect(
      hasActionableCorrections({
        retryFeedback: {
          failureCode: "invalid-response",
          corrections: [
            {
              kind: "factual-claim-text",
              path: "sections.0.blocks.0.claims.0.text",
              instruction: "corrupted",
            },
            {
              kind: "invalid-evidence-reference",
              path: "sections.0.blocks.1.claims.0.evidenceChunkIds.0",
              instruction: "corrupted",
            },
            {
              kind: "uncovered-substantive-text",
              path: "sections.0.blocks.2.text",
              instruction: "corrupted",
            },
          ],
        },
      }),
    ).toBe(false);
    expect(JSON.stringify(recovered)).not.toContain("retryFeedback");
    expect(JSON.stringify(authorRequests[1])).not.toContain("private rejected proposal");
  });

  it("persists an absolute retry time and blocks resume until the provider delay passes", async () => {
    let now = timestamp;
    const failure = Object.assign(new Error("private provider body"), {
      code: "rate-limit",
      retryAfterMs: 4_000,
      retryable: true,
    });
    let calls = 0;
    const { engine, author } = engineFixture({
      now: () => now,
      author: async () => {
        calls += 1;
        if (calls === 1) throw failure;
        return execution(artifact(), "anthropic", "author-test");
      },
    });

    const failed = await engine.start(request());
    expect(failed.lastError).toMatchObject({
      code: "rate-limit",
      retryable: true,
      retryNotBefore: "2026-08-12T10:00:04.000Z",
    });

    const early = await engine.resume("run-1", { context: context() });
    expect(early).toEqual(failed);
    expect(author).toHaveBeenCalledOnce();

    now = "2026-08-12T10:00:04.000Z";
    const recovered = await engine.resume("run-1", { context: context() });
    expect(recovered.state).toBe("awaiting-approval");
    expect(author).toHaveBeenCalledTimes(2);
  });

  it("applies a durable fallback cooldown when a rate limit omits retry timing", async () => {
    const failure = Object.assign(new Error("private provider body"), {
      code: "rate-limit",
      retryable: true,
    });
    const { engine } = engineFixture({
      author: async () => {
        throw failure;
      },
    });

    const failed = await engine.start(request());

    expect(failed.lastError).toMatchObject({
      code: "rate-limit",
      retryNotBefore: "2026-08-12T10:00:05.000Z",
    });
  });

  it("pauses on a subscription usage limit, keeps completed steps, and retries the step on resume", async () => {
    const resetsAt = "2026-10-16T15:00:00.000Z";
    let criticCalls = 0;
    const { engine, author, critic, store } = engineFixture({
      critic: async () => {
        criticCalls += 1;
        if (criticCalls === 1) {
          throw Object.assign(new Error("private CLI output"), {
            code: "usage-limit",
            retryable: false,
            usageLimitResetsAt: resetsAt,
          });
        }
        return execution({ findings: [] }, "openai", "critic-test");
      },
    });

    const paused = await engine.start(request());

    expect(paused.state).toBe("paused");
    expect(paused.currentStep).toBe("critic");
    expect(paused.lastError).toMatchObject({
      code: "usage-limit",
      provider: "openai",
      step: "critic",
      usageLimitResetsAt: resetsAt,
    });
    expect(JSON.stringify(paused)).not.toContain("private CLI output");
    // The author step stays completed; the interrupted critic step left no failed record.
    expect(paused.artifact).not.toBeNull();
    expect(paused.executionHistory.map(({ step, status }) => `${step}:${status}`)).toEqual([
      "author:completed",
    ]);
    expect((await store.listEvents("run-1")).map(({ type }) => type)).toContain(
      "provider.usage-limit",
    );

    const resumed = await engine.resume("run-1", { context: context() });

    expect(author).toHaveBeenCalledOnce();
    expect(critic).toHaveBeenCalledTimes(2);
    expect(resumed.state).toBe("awaiting-approval");
    expect(resumed.lastError).toBeNull();
    expect(resumed.executionHistory.map(({ step, status }) => `${step}:${status}`)).toEqual([
      "author:completed",
      "critic:completed",
    ]);
  });

  it("pauses again, without using up attempts, when the usage limit is still in effect", async () => {
    const { engine, author } = engineFixture({
      author: async () => {
        throw Object.assign(new Error("limit"), { code: "usage-limit" });
      },
    });

    let snapshot = await engine.start(request());
    for (let resume = 0; resume < 5; resume += 1) {
      expect(snapshot.state).toBe("paused");
      snapshot = await engine.resume("run-1", { context: context() });
    }

    expect(snapshot.state).toBe("paused");
    expect(snapshot.executionHistory).toEqual([]);
    expect(snapshot.lastError).toMatchObject({ code: "usage-limit", attempt: 1 });
    expect(snapshot.lastError?.usageLimitResetsAt).toBeUndefined();
    expect(author).toHaveBeenCalledTimes(6);
  });

  it("drops a usage-limit reset time that is not a strict UTC instant", async () => {
    const { engine } = engineFixture({
      author: async () => {
        throw Object.assign(new Error("limit"), {
          code: "usage-limit",
          usageLimitResetsAt: "tomorrow at 3pm",
        });
      },
    });

    const paused = await engine.start(request());

    expect(paused.state).toBe("paused");
    expect(paused.lastError?.usageLimitResetsAt).toBeUndefined();
  });

  it("bounds orchestration retries at three attempts across persisted resumes", async () => {
    const failure = Object.assign(new Error("secret provider response"), {
      code: "transient",
      retryable: true,
      requestId: "safe-request-id",
    });
    const { engine, author } = engineFixture({ author: async () => Promise.reject(failure) });

    let snapshot = await engine.start(request());
    snapshot = await engine.resume("run-1", { context: context() });
    snapshot = await engine.resume("run-1", { context: context() });
    const afterLimit = await engine.resume("run-1", { context: context() });

    expect(author).toHaveBeenCalledTimes(3);
    expect(snapshot.lastError).toMatchObject({
      attempt: 3,
      maxAttempts: 3,
      retryable: false,
      providerRequestId: "safe-request-id",
    });
    expect(afterLimit).toEqual(snapshot);
    expect(JSON.stringify(snapshot)).not.toContain("secret provider response");
  });

  it("allows bounded authentication recovery after credentials are corrected", async () => {
    let attempts = 0;
    const { engine, author } = engineFixture({
      author: async () => {
        attempts += 1;
        if (attempts === 1) {
          throw Object.assign(new Error("credential response body"), {
            code: "authentication",
            retryable: false,
          });
        }
        return execution(artifact(), "anthropic", "author-test");
      },
    });

    const failed = await engine.start(request());
    expect(failed.lastError).toMatchObject({
      code: "authentication",
      retryable: true,
      attempt: 1,
      maxAttempts: 3,
    });

    const recovered = await engine.resume("run-1", { context: context() });
    expect(recovered.state).toBe("awaiting-approval");
    expect(author).toHaveBeenCalledTimes(2);
  });

  it("allowlists failure codes and drops secret-shaped or unbounded provider request ids", async () => {
    const secretRequestId = `sk-proj-${"secret".repeat(30)}`;
    const { engine } = engineFixture({
      author: async () =>
        Promise.reject(
          Object.assign(new Error("raw secret provider body"), {
            code: "sdk-secret-code",
            retryable: true,
            requestId: secretRequestId,
          }),
        ),
    });

    const failed = await engine.start(request());
    const serialized = JSON.stringify({ failed, events: await engine.events("run-1") });

    expect(failed.lastError).toMatchObject({
      code: "provider-error",
      providerRequestId: null,
      retryable: false,
    });
    expect(failed.executionHistory[0]).toMatchObject({
      errorCode: "provider-error",
      providerRequestId: null,
    });
    expect(serialized).not.toContain("sdk-secret-code");
    expect(serialized).not.toContain(secretRequestId);
    expect(serialized).not.toContain("raw secret provider body");
  });

  it("rejects returning an artifact-bearing provider failure to review without a critique", async () => {
    const { engine, critic, store } = engineFixture({
      critic: async () =>
        Promise.reject(
          Object.assign(new Error("private body"), { code: "permission", retryable: true }),
        ),
    });
    const failed = await engine.start(request());

    expect(failed.state).toBe("provider-error");
    expect(failed.artifact).not.toBeNull();
    expect(failed.lastError).toMatchObject({ code: "permission", retryable: false });
    await expect(engine.recoverToReview("run-1")).rejects.toThrow(
      /completed independent critic review/i,
    );
    expect(critic).toHaveBeenCalledOnce();
    expect(await store.loadRun("run-1")).toEqual(failed);
  });

  it("names the failed call's role, company, model and route without its message", async () => {
    const { engine } = engineFixture({
      critic: async () =>
        Promise.reject(
          Object.assign(new Error("Rate limit reached while reading SYNTHETIC-CANDIDATE-TEXT"), {
            code: "rate-limit",
            retryable: true,
            route: "openai-api",
            status: 429,
            providerErrorType: "tokens",
            providerErrorCode: "rate_limit_exceeded",
            rateLimit: "tokens",
            retryAfterSeconds: 20,
          }),
        ),
    });
    const failed = await engine.start(request());
    const failedCall = {
      role: "critic",
      company: "openai",
      model: "critic-test",
      route: "openai-api",
      status: 429,
      providerErrorType: "tokens",
      providerErrorCode: "rate_limit_exceeded",
      rateLimit: "tokens",
      retryAfterSeconds: 20,
    };

    expect(failed.lastError).toMatchObject({ code: "rate-limit", step: "critic", failedCall });
    expect(failed.executionHistory.at(-1)).toMatchObject({ status: "failed", failedCall });
    expect(JSON.stringify(failed)).not.toContain("SYNTHETIC-CANDIDATE-TEXT");
  });

  it("drops a failed call's fields that are not identities, tokens or numbers", async () => {
    const { engine } = engineFixture({
      author: async () =>
        Promise.reject(
          Object.assign(new Error("private body"), {
            code: "authentication",
            route: "Vertex AI near private body",
            status: "401",
            providerErrorType: "private body",
            rateLimit: "private",
            retryAfterSeconds: 1.5,
          }),
        ),
    });
    const failed = await engine.start(request());

    expect(failed.lastError?.failedCall).toEqual({
      role: "author",
      company: "anthropic",
      model: "author-test",
    });
  });

  it("recovers a legacy awaiting-approval critic failure without invoking the author", async () => {
    const savedArtifact = artifact();
    let criticAttempts = 0;
    const { engine, author, critic, store } = engineFixture({
      author: async () => execution(savedArtifact, "anthropic", "author-test"),
      critic: async () => {
        criticAttempts += 1;
        if (criticAttempts === 1) {
          throw Object.assign(new Error("temporary critic failure"), { code: "timeout" });
        }
        return execution({ findings: [] }, "openai", "critic-test");
      },
    });

    const failed = await engine.start(request());
    const legacy = {
      ...failed,
      state: "awaiting-approval" as const,
      currentStep: null,
      approval: "pending" as const,
    };
    await store.saveRun(legacy);

    const recovered = await engine.resume("run-1", {
      context: context(),
      budget: { maxRounds: 99, maxCostUsd: 99 },
    });

    expect(recovered).toMatchObject({
      state: "awaiting-approval",
      round: failed.round,
      contextSnapshotId: failed.contextSnapshotId,
      artifact: savedArtifact,
      budget: failed.budget,
    });
    expect(recovered.executionHistory).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ step: "author", status: "completed" }),
        expect.objectContaining({ step: "critic", status: "failed", attempt: 1 }),
        expect.objectContaining({ step: "critic", status: "completed", attempt: 2 }),
      ]),
    );
    expect(author).toHaveBeenCalledOnce();
    expect(critic).toHaveBeenCalledTimes(2);
  });

  it("leaves non-retryable and exhausted legacy critic failures unchanged", async () => {
    const createLegacy = async (lastError: RunSnapshot["lastError"]) => {
      const store = new InMemoryRunStore();
      const failedCritic: ExecutionRecord = {
        ...critiqueExecution({
          id: "run-1:1:critic:attempt:3",
          status: "failed",
          attempt: 3,
          maxAttempts: 3,
          retryable: false,
        }),
      };
      const snapshot: RunSnapshot = {
        ...pausedSnapshot(),
        state: "awaiting-approval",
        currentStep: null,
        artifact: artifact(),
        executionHistory: [failedCritic],
        lastError,
      };
      await store.saveRun(snapshot);
      const { engine, critic } = engineFixture({ store });
      const unchanged = await engine.resume("run-1", { context: context() });
      return { critic, snapshot, unchanged };
    };

    const nonRetryableError: RunSnapshot["lastError"] = {
      code: "permission",
      message: "The provider request failed. Retry is not available.",
      provider: "openai",
      modelId: "critic-test",
      step: "critic",
      attempt: 1,
      maxAttempts: 3,
      retryable: false,
      providerRequestId: null,
    };
    const exhaustedError: RunSnapshot["lastError"] = {
      ...nonRetryableError,
      attempt: 3,
      retryable: true,
    };

    const nonRetryable = await createLegacy(nonRetryableError);
    const exhausted = await createLegacy(exhaustedError);

    expect(nonRetryable.unchanged).toEqual(nonRetryable.snapshot);
    expect(exhausted.unchanged).toEqual(exhausted.snapshot);
    expect(nonRetryable.critic).not.toHaveBeenCalled();
    expect(exhausted.critic).not.toHaveBeenCalled();
  });

  it("rejects revision requests from a legacy awaiting-approval snapshot", async () => {
    const store = new InMemoryRunStore();
    await store.saveRun({
      ...pausedSnapshot(),
      state: "awaiting-approval",
      currentStep: null,
      artifact: artifact(),
      lastError: {
        code: "timeout",
        message: "The provider request failed. You can retry safely.",
        provider: "openai",
        modelId: "critic-test",
        step: "critic",
        attempt: 1,
        maxAttempts: 3,
        retryable: true,
        providerRequestId: null,
      },
    });
    const { engine } = engineFixture({ store });

    await expect(engine.requestRevision("run-1")).rejects.toThrow(
      /completed independent critic review/i,
    );
  });

  it("pauses and stops without running a provider, then resumes a paused run", async () => {
    const store = new InMemoryRunStore();
    await store.saveRun(pausedSnapshot());
    const { engine, author } = engineFixture({ store });

    const paused = await engine.pause("run-1");
    expect(paused.state).toBe("paused");
    expect(author).not.toHaveBeenCalled();

    const resumed = await engine.resume("run-1", { context: context() });
    expect(resumed.state).toBe("awaiting-approval");
    expect(author).toHaveBeenCalledOnce();

    const stopped = await engine.stop("run-1");
    expect(stopped.state).toBe("stopped");
    expect(stopped.currentStep).toBeNull();
    expect(await engine.stop("run-1")).toEqual(stopped);
    expect(
      (await engine.events("run-1")).filter((event) => event.type === "user.stopped"),
    ).toHaveLength(1);
  });

  it("ends a run whose cost budget leaves no room for a first draft (#4121)", async () => {
    const { engine, author, critic } = engineFixture();

    const result = await engine.start(request({ budget: { maxRounds: 3, maxCostUsd: 0 } }));

    expect(result.state).toBe("budget-exhausted");
    expect(result.latestEvaluation).toBeNull();
    expect(author).not.toHaveBeenCalled();
    expect(critic).not.toHaveBeenCalled();
    expect((await engine.events("run-1")).map((event) => event.type)).toContain("budget.exhausted");
    // Nothing is left to finish: neither a resume nor a release asks for an approval.
    expect((await engine.releasePause("run-1")).state).toBe("budget-exhausted");
    expect((await engine.resume("run-1")).state).toBe("budget-exhausted");
  });

  describe("a limit that hits before the first draft, with an extra on offer (#4139)", () => {
    const extra = { costUsd: 2, durationMs: 60_000 };
    const refuses = (times: number) => {
      let calls = 0;
      return async () => {
        calls += 1;
        if (calls <= times) throw new CallCostBudgetError(2.5, 1);
        return execution(artifact(), "anthropic", "author-test");
      };
    };
    const limited = request({ budget: { maxRounds: 3, maxCostUsd: 4, maxDurationMs: 600_000 } });
    const types = async (engine: ReturnType<typeof engineFixture>["engine"]) =>
      (await engine.events("run-1")).map((event) => event.type);

    it("goes on once from the same step and reaches its draft", async () => {
      const { engine, author } = engineFixture({ author: refuses(1) });
      await engine.begin(limited);
      const claim = vi.fn(async () => true);

      const result = await engine.resume("run-1", {
        context: context(),
        budget: limited.budget,
        draftContinuation: { ...extra, claim },
      });

      expect(result.state).toBe("awaiting-approval");
      expect(result.artifact).not.toBeNull();
      expect(result.budget).toMatchObject({ maxCostUsd: 6, maxDurationMs: 660_000 });
      expect(budgetBeforeExtras(result)).toEqual(limited.budget);
      expect(claim).toHaveBeenCalledOnce();
      expect(author).toHaveBeenCalledTimes(2);
      expect(await types(engine)).toContain("budget.extended");
      expect(await types(engine)).not.toContain("budget.exhausted");
    });

    it("ends without a draft the second time, and never claims twice", async () => {
      const { engine, author } = engineFixture({ author: refuses(5) });
      await engine.begin(limited);
      const claim = vi.fn(async () => true);

      const result = await engine.resume("run-1", {
        context: context(),
        draftContinuation: { ...extra, claim },
      });

      expect(result).toMatchObject({ state: "budget-exhausted", artifact: null });
      expect(claim).toHaveBeenCalledOnce();
      expect(author).toHaveBeenCalledTimes(2);
    });

    it("keeps the extra when a later job resumes it with the workspace's own limit", async () => {
      let calls = 0;
      let minute = 0;
      const { engine } = engineFixture({
        now: () => new Date(Date.parse(timestamp) + minute * 60_000).toISOString(),
        author: async () => {
          calls += 1;
          if (calls === 1) throw new CallCostBudgetError(2.5, 1);
          if (calls === 2) {
            throw Object.assign(new Error("busy"), { code: "invalid-response", retryable: true });
          }
          return execution(artifact(), "anthropic", "author-test");
        },
      });
      await engine.begin(limited);
      const waiting = await engine.resume("run-1", {
        context: context(),
        draftContinuation: extra,
      });
      expect(waiting.state).toBe("provider-error");
      minute = 5;

      const result = await engine.resume("run-1", { context: context(), budget: limited.budget });

      expect(result.artifact).not.toBeNull();
      expect(result.budget).toMatchObject({ maxCostUsd: 6, maxDurationMs: 660_000 });
    });

    it("ends at its own limit when the extra is refused, cannot be claimed or cannot help", async () => {
      const offers = [
        { ...extra, claim: async () => false },
        {
          ...extra,
          claim: async () => {
            throw new Error("database");
          },
        },
      ];
      for (const offer of offers) {
        const { engine } = engineFixture({ author: refuses(1) });
        await engine.begin(limited);
        const result = await engine.resume("run-1", {
          context: context(),
          draftContinuation: offer,
        });
        expect(result.state).toBe("budget-exhausted");
        expect(result.budget).toEqual(limited.budget);
      }
      const claim = vi.fn(async () => true);
      const { engine } = engineFixture();
      await engine.begin(limited);
      const result = await engine.resume("run-1", {
        context: context(),
        budget: { maxRounds: 3, maxCostUsd: 0 },
        draftContinuation: { costUsd: 0, durationMs: 0, claim },
      });
      expect(result.state).toBe("budget-exhausted");
      expect(claim).not.toHaveBeenCalled();
    });

    it("gives nothing to a run that has its draft", async () => {
      const claim = vi.fn(async () => true);
      const { engine } = engineFixture({
        critic: async () => {
          throw new CallCostBudgetError(2.5, 1);
        },
      });
      await engine.begin(limited);
      const result = await engine.resume("run-1", {
        context: context(),
        draftContinuation: { ...extra, claim },
      });
      expect(result.state).toBe("awaiting-approval");
      expect(claim).not.toHaveBeenCalled();
    });
  });

  describe("one more round past the run's limits (#3649)", () => {
    const oneRound = request({ budget: { maxRounds: 1, maxCostUsd: 4, maxDurationMs: 600_000 } });
    const extraRound = { reservationId: "run-1#round-a1" };

    it("adds the round, records what pays for it and keeps it through a resume", async () => {
      const { engine } = engineFixture();
      const checked = await engine.start(oneRound);
      expect(checked.state).toBe("awaiting-approval");
      await expect(engine.requestRevision("run-1")).rejects.toThrow(/Maximum round limit/u);

      const revising = await engine.requestRevision("run-1", { extraRound });

      expect(revising).toMatchObject({ state: "revising", budget: { maxRounds: 2 } });
      expect(revising.extraRounds).toMatchObject([
        { ...extraRound, round: 2, spentBeforeUsd: checked.totalCostUsd },
      ]);
      // A worker resumes with the workspace's own limits; the extra stays on top of them.
      const result = await engine.resume("run-1", {
        context: context(),
        budget: oneRound.budget,
      });
      expect(result).toMatchObject({ state: "awaiting-approval", round: 2 });
      expect(result.budget.maxRounds).toBe(2);
      expect(budgetBeforeExtras(result)).toEqual(oneRound.budget);
    });

    it("refuses it while the run has a revision of its own left", async () => {
      const { engine } = engineFixture();
      const checked = await engine.start(
        request({ budget: { maxRounds: 3, maxCostUsd: 4, maxDurationMs: 600_000 } }),
      );
      expect(extraRoundOffer(checked, checked.updatedAt)).toBeNull();
      await expect(engine.requestRevision("run-1", { extraRound })).rejects.toThrow(
        /not on offer/u,
      );
    });

    it("offers what a spent cost limit needs, and nothing when a round costs too much", async () => {
      const { engine } = engineFixture();
      const checked = await engine.start(oneRound);
      const spent = (usd: number) => ({
        ...checked,
        budget: { maxRounds: 3, maxCostUsd: 2 },
        totalCostUsd: usd,
        executionHistory: checked.executionHistory.map((entry, index) => ({
          ...entry,
          estimatedUsd: index === 0 ? usd : 0,
        })),
      });

      expect(extraRoundOffer(spent(1.6), checked.updatedAt)).toMatchObject({
        round: 2,
        costUsd: 1.6,
        spendUsd: 2,
      });
      expect(extraRoundOffer(spent(2.5), checked.updatedAt)).toBeNull();
    });

    it("reads the run back from a round's reservation id", () => {
      const id = extraRoundReservationId("run-1", "a1");
      expect(id).toBe(extraRound.reservationId);
      expect(reservedRunId(id)).toBe("run-1");
      expect(reservedRunId("run-1")).toBe("run-1");
    });
  });

  it("never saves a run in budget-exhausted on its way to approval (#3639)", async () => {
    const store = new InMemoryRunStore();
    const saved: string[] = [];
    const saveRun = store.saveRun.bind(store);
    store.saveRun = async (snapshot) => {
      saved.push(snapshot.state);
      return saveRun(snapshot);
    };
    const { engine } = engineFixture({
      store,
      critic: async () => {
        throw new CallCostBudgetError(2.5, 1);
      },
    });

    await engine.start(request({ budget: { maxRounds: 3, maxCostUsd: 3 } }));

    expect(saved).not.toContain("budget-exhausted");
    expect(saved.at(-1)).toBe("awaiting-approval");
  });

  it("finishes a budget stop an earlier engine left half done on resume (#3639)", async () => {
    const { engine, store, author } = engineFixture({
      critic: async () => {
        throw new CallCostBudgetError(2.5, 1);
      },
    });
    const stopped = await engine.start(request({ budget: { maxRounds: 3, maxCostUsd: 3 } }));
    author.mockClear();
    const halfDone = {
      ...stopped,
      state: "budget-exhausted" as const,
      approval: "pending" as const,
    };
    await store.saveRun(halfDone);

    // The release accepts it without a change; the queued resume finishes it.
    expect((await engine.releasePause("run-1")).state).toBe("budget-exhausted");
    const result = await engine.resume("run-1");

    expect(result.state).toBe("awaiting-approval");
    expect(author).not.toHaveBeenCalled();
  });

  it("stops before a call whose worst cost would pass the remaining budget, billing nothing", async () => {
    const { engine, author, critic } = engineFixture({
      critic: async (request) => {
        const { remainingCostUsd } = request as { readonly remainingCostUsd?: number };
        throw new CallCostBudgetError(2.5, remainingCostUsd ?? Number.NaN);
      },
    });

    const result = await engine.start(request({ budget: { maxRounds: 3, maxCostUsd: 3 } }));

    expect(author.mock.calls[0]?.[0]).toMatchObject({ remainingCostUsd: 3 });
    expect(critic.mock.calls[0]?.[0]).toMatchObject({ remainingCostUsd: 2.99 });
    expect(result.state).toBe("awaiting-approval");
    expect(result.totalCostUsd).toBe(0.01);
    expect(result.executionHistory.map(({ step, status }) => [step, status])).toEqual([
      ["author", "completed"],
    ]);
    expect(
      (await engine.events("run-1")).find((event) => event.type === "budget.exhausted")?.details,
    ).toEqual({
      reason:
        "maximum cost budget exhausted: the next call could cost up to $2.50 and $2.99 remains",
    });
  });

  it("sends no remaining budget to an agent of a run without a cost limit", async () => {
    const { engine, author } = engineFixture();

    await engine.start(request({ budget: { maxRounds: 1 } }));

    expect(author.mock.calls[0]?.[0]).not.toHaveProperty("remainingCostUsd");
  });

  it("stops a cost-capped run after a metered call whose cost could not be estimated", async () => {
    const unpriced = async () => ({
      ...execution(artifact(), "anthropic", "author-test"),
      route: "vertex-ai",
      estimatedUsd: null,
    });
    const capped = engineFixture({ author: unpriced });
    const subscription = engineFixture({
      author: async () => ({ ...(await unpriced()), route: "user-session" }),
    });

    const stopped = await capped.engine.start(request({ budget: { maxRounds: 3, maxCostUsd: 5 } }));
    const unmetered = await subscription.engine.start(
      request({ budget: { maxRounds: 3, maxCostUsd: 5 } }),
    );

    expect(stopped.state).toBe("awaiting-approval");
    expect(capped.critic).not.toHaveBeenCalled();
    expect(
      (await capped.engine.events("run-1")).find((event) => event.type === "budget.exhausted")
        ?.details,
    ).toMatchObject({ reason: expect.stringContaining("could not be estimated") });
    expect(subscription.critic).toHaveBeenCalled();
    expect(unmetered.state).toBe("awaiting-approval");
  });

  it("reuses a completed persisted execution instead of calling the provider twice", async () => {
    const store = new InMemoryRunStore();
    const savedArtifact = artifact();
    const completed: ExecutionRecord<DraftArtifact> = {
      ...execution(savedArtifact, "anthropic", "author-test"),
      id: "run-1:1:author:attempt:1",
      runId: "run-1",
      contextSnapshotId: "context-1",
      round: 1,
      step: "author",
      status: "completed",
      outputFindings: [{ code: "thin-draft", severity: "error", message: "The draft is thin." }],
    };
    await store.saveExecution(completed);
    await store.saveRun({ ...pausedSnapshot(), executionHistory: [] });
    const { engine, author, critic } = engineFixture({ store });

    const result = await engine.resume("run-1", { context: context() });

    expect(result.state).toBe("awaiting-approval");
    expect(result.executionHistory.map((item) => item.id)).toContain(completed.id);
    // What the step found about its own draft survives the restart (#4005).
    expect(result.findings).toContainEqual(expect.objectContaining({ code: "thin-draft" }));
    expect(author).not.toHaveBeenCalled();
    expect(critic).toHaveBeenCalledOnce();
    expect((await engine.events("run-1")).map((event) => event.type)).toContain("execution.reused");
  });

  it("persists snapshots, executions, and ordered events through the storage adapter", async () => {
    const values = new Map<string, string>();
    const auditEvents: Array<{
      readonly eventType: string;
      readonly entityId: string;
      readonly payload: JsonValue;
      readonly workspaceId: string;
    }> = [];
    const savedSnapshots: RunSnapshotRecordInput[] = [];
    const store = createStorageRunStore({
      get: async (key) => values.get(key),
      set: async (key, value) => {
        values.set(key, value);
      },
      appendAuditEvent: async (event) => {
        auditEvents.push(event);
      },
      listAuditEvents: async (workspaceId) =>
        auditEvents
          .filter((event) => event.workspaceId === workspaceId)
          .map((event, index) => ({ ...event, sequence: index + 1 })),
      saveRunSnapshot: async (input) => {
        savedSnapshots.push(input);
      },
    });
    const snapshot = pausedSnapshot();
    await store.saveRun(snapshot);
    const savedEvent = await store.appendEvent({
      id: "run-1:event:1",
      runId: "run-1",
      workspaceId: "workspace-1",
      type: "run.created",
      state: "drafting",
      round: 1,
      step: "author",
      createdAt: timestamp,
    });

    expect(await store.loadRun("run-1")).toEqual(snapshot);
    expect(savedSnapshots).toHaveLength(1);
    expect(
      await resolveSnapshotPayload(
        { get: async (key) => values.get(key) },
        savedSnapshots[0]?.payload,
      ),
    ).toEqual(snapshot);
    expect(await store.listEvents("run-1")).toEqual([savedEvent]);
    await expect(
      store.saveExecution({
        id: "run-1:1:author:attempt:1",
        runId: "run-1",
        contextSnapshotId: "context-1",
        round: 1,
        step: "author",
        status: "failed",
        provider: "unknown",
        modelId: "unknown",
        providerRequestId: null,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedUsd: null,
        completedAt: timestamp,
        errorCode: "timeout",
      }),
    ).resolves.toBeUndefined();
    await expect(
      store.saveExecution({
        id: "run-1:1:author:attempt:1",
        runId: "run-1",
        contextSnapshotId: "context-1",
        round: 1,
        step: "author",
        status: "failed",
        provider: "different-provider",
        modelId: "different-model",
        providerRequestId: null,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedUsd: null,
        completedAt: timestamp,
        errorCode: "different-error",
      }),
    ).rejects.toThrow(/immutable/);
  });

  it("restores provider recovery metadata from a fresh storage adapter", async () => {
    const values = new Map<string, string>();
    const snapshots: RunSnapshotRecordInput[] = [];
    const storage = {
      get: async (key: string) => values.get(key),
      set: async (key: string, value: string) => {
        values.set(key, value);
      },
      appendAuditEvent: async () => undefined,
      listAuditEvents: async () => [],
      saveRunSnapshot: async (input: RunSnapshotRecordInput) => {
        snapshots.push(input);
      },
    };
    const failed: RunSnapshot = {
      ...pausedSnapshot(),
      state: "provider-error",
      lastError: {
        code: "timeout",
        message: "The provider request failed. You can retry safely.",
        provider: "anthropic",
        modelId: "author-test",
        step: "author",
        attempt: 1,
        maxAttempts: 3,
        retryable: true,
        providerRequestId: "request-1",
      },
    };

    await createStorageRunStore(storage).saveRun(failed);
    const restored = await createStorageRunStore(storage).loadRun("run-1");

    expect(restored).toEqual(failed);
    expect(snapshots[0]?.lastError).toMatchObject({ code: "timeout", retryable: true });
  });

  it("queries retrieval port and passes retrieved evidence to author and critic", async () => {
    const scoredChunk = {
      id: "chunk-1",
      workspaceId: "workspace-1",
      sourceId: "source-1",
      ordinal: 0,
      lineStart: 1,
      lineEnd: 10,
      checksum: "a".repeat(64),
      text: "TypeScript systems engineer",
      rank: -1.5,
    };
    const retrieval = {
      queryEvidence: vi.fn(async () => [scoredChunk]),
    };
    const { engine, author, critic } = engineFixture({ retrieval });

    await engine.start(request());

    expect(retrieval.queryEvidence).toHaveBeenCalled();
    expect(author).toHaveBeenCalledWith(
      expect.objectContaining({
        retrievedEvidence: [scoredChunk],
      }),
    );
    expect(critic).toHaveBeenCalledWith(
      expect.objectContaining({
        retrievedEvidence: [scoredChunk],
      }),
    );
  });

  it("does not silently discard retrieval failure for a selected candidate knowledge base", async () => {
    const retrievalFailure = new Error("selected candidate knowledge retrieval failed");
    const retrieval = { queryEvidence: vi.fn(async () => Promise.reject(retrievalFailure)) };
    const { engine, author } = engineFixture({ retrieval });
    const selectedContext = createContextSnapshot({
      ...context(),
      candidateKnowledgeSelection: {
        schemaVersion: 1,
        capturedAt: timestamp,
        entries: [
          {
            storeId: "store-1",
            knowledgeBaseId: "knowledge-1",
            sources: [
              {
                sourceId: "source-1",
                versionId: "version-1",
                lifecycleRevision: {
                  knowledgeBaseState: "active",
                  knowledgeBaseArchivedAt: null,
                  versionId: "version-1",
                  version: 1,
                  createdAt: timestamp,
                  managed: true,
                  originBoundAt: timestamp,
                  observation: null,
                  retirement: null,
                  provenanceFetchedAt: null,
                  directory: null,
                },
              },
            ],
          },
        ],
      },
    });

    const snapshot = await engine.start(request({ context: selectedContext }));

    expect(snapshot).toMatchObject({
      state: "provider-error",
      lastError: { code: "provider-error", retryable: false, step: "author" },
    });
    expect(retrieval.queryEvidence).toHaveBeenCalledOnce();
    expect(author).not.toHaveBeenCalled();
  });

  it("accounts exact active author and critic time against the duration cap", async () => {
    let now = timestamp;
    const { engine, store } = engineFixture({
      now: () => now,
      author: async () => {
        now = "2026-08-12T10:00:00.100Z";
        return execution(artifact(), "anthropic", "author-test");
      },
      critic: async () => {
        now = "2026-08-12T10:00:00.250Z";
        return execution({ findings: [] }, "openai", "critic-test");
      },
    });

    const reviewed = await engine.start(request({ budget: { maxRounds: 3, maxDurationMs: 250 } }));

    expect(reviewed).toMatchObject({
      state: "awaiting-approval",
      durationAccounting: { activeDurationMs: 250, activeSince: null },
    });
    await expect(engine.requestRevision("run-1")).rejects.toThrow(/used up its time limit/i);
    expect(await store.loadRun("run-1")).toEqual(reviewed);
  });

  it("excludes a long approval wait before resuming active revision work", async () => {
    let now = timestamp;
    let authorCalls = 0;
    let criticCalls = 0;
    const { engine, author, critic } = engineFixture({
      now: () => now,
      author: async () => {
        authorCalls += 1;
        now = authorCalls === 1 ? "2026-08-12T10:00:00.100Z" : "2026-08-12T11:00:00.050Z";
        return execution(artifact(), "anthropic", "author-test");
      },
      critic: async () => {
        criticCalls += 1;
        now = criticCalls === 1 ? "2026-08-12T10:00:00.200Z" : "2026-08-12T11:00:00.050Z";
        return execution({ findings: [] }, "openai", "critic-test");
      },
    });

    // Room for one more round like the first (#3699), so the revision may start.
    const reviewed = await engine.start(request({ budget: { maxRounds: 3, maxDurationMs: 500 } }));
    now = "2026-08-12T11:00:00.000Z";
    const revision = await engine.requestRevision("run-1");
    expect(revision.durationAccounting).toEqual({
      activeDurationMs: 200,
      activeSince: "2026-08-12T11:00:00.000Z",
    });

    now = "2026-08-12T11:00:00.050Z";
    const resumed = await engine.resume("run-1", { context: context() });

    expect(reviewed.durationAccounting).toEqual({
      activeDurationMs: 200,
      activeSince: null,
    });
    // The 50 ms the request waited to be taken is not working time either (#3699).
    expect(resumed).toMatchObject({
      state: "awaiting-approval",
      durationAccounting: { activeDurationMs: 200, activeSince: null },
    });
    expect(author).toHaveBeenCalledTimes(2);
    expect(critic).toHaveBeenCalledTimes(2);
  });

  it("preserves duration accounting across pause and a fresh engine instance", async () => {
    let now = timestamp;
    const store = new InMemoryRunStore();
    const first = engineFixture({ store, now: () => now });
    await first.engine.begin(request({ budget: { maxRounds: 3, maxDurationMs: 300 } }));

    now = "2026-08-12T10:00:00.100Z";
    const paused = await first.engine.pause("run-1");
    expect(paused.durationAccounting).toEqual({
      activeDurationMs: 100,
      activeSince: null,
    });

    now = "2026-08-12T10:00:01.000Z";
    const second = engineFixture({
      store,
      now: () => now,
      author: async () => {
        now = "2026-08-12T10:00:01.100Z";
        return execution(artifact(), "anthropic", "author-test");
      },
      critic: async () => {
        now = "2026-08-12T10:00:01.200Z";
        return execution({ findings: [] }, "openai", "critic-test");
      },
    });
    const resumed = await second.engine.resume("run-1", { context: context() });

    expect(resumed).toMatchObject({
      state: "awaiting-approval",
      durationAccounting: { activeDurationMs: 300, activeSince: null },
    });
  });

  it("does not count the time nobody held the run toward the duration cap (#3699)", async () => {
    let now = timestamp;
    const store = new InMemoryRunStore();
    const first = engineFixture({ store, now: () => now });
    await first.engine.begin(request({ budget: { maxRounds: 3, maxDurationMs: 300 } }));

    // The worker is gone for an hour, far past the cap, then another one takes the run.
    now = "2026-08-12T11:00:00.000Z";
    const second = engineFixture({
      store,
      now: () => now,
      author: async () => {
        now = "2026-08-12T11:00:00.100Z";
        return execution(artifact(), "anthropic", "author-test");
      },
      critic: async () => {
        now = "2026-08-12T11:00:00.200Z";
        return execution({ findings: [] }, "openai", "critic-test");
      },
    });
    const resumed = await second.engine.resume("run-1", { context: context() });

    expect(resumed).toMatchObject({
      state: "awaiting-approval",
      durationAccounting: { activeDurationMs: 200, activeSince: null },
    });
  });

  it("excludes provider-error retry waits while retaining failed active time", async () => {
    let now = timestamp;
    let attempts = 0;
    const { engine, author } = engineFixture({
      now: () => now,
      author: async () => {
        attempts += 1;
        if (attempts === 1) {
          now = "2026-08-12T10:00:00.100Z";
          throw Object.assign(new Error("temporary failure"), { code: "timeout" });
        }
        now = "2026-08-12T10:00:01.100Z";
        return execution(artifact(), "anthropic", "author-test");
      },
      critic: async () => {
        now = "2026-08-12T10:00:01.200Z";
        return execution({ findings: [] }, "openai", "critic-test");
      },
    });

    const failed = await engine.start(request({ budget: { maxRounds: 3, maxDurationMs: 300 } }));
    expect(failed).toMatchObject({
      state: "provider-error",
      durationAccounting: { activeDurationMs: 100, activeSince: null },
    });

    now = "2026-08-12T10:00:01.000Z";
    const recovered = await engine.resume("run-1", { context: context() });

    expect(recovered).toMatchObject({
      state: "awaiting-approval",
      durationAccounting: { activeDurationMs: 300, activeSince: null },
    });
    expect(author).toHaveBeenCalledTimes(2);
  });

  it("rejects an over-budget legacy approval snapshot without mutation or provider calls", async () => {
    const now = "2026-08-12T10:00:01.000Z";
    const store = new InMemoryRunStore();
    const legacy: RunSnapshot = {
      ...pausedSnapshot(),
      state: "awaiting-approval",
      currentStep: null,
      artifact: artifact(),
      budget: { maxRounds: 3, maxDurationMs: 250 },
      executionHistory: [critiqueExecution()],
    };
    await store.saveRun(legacy);
    const { engine, author, critic } = engineFixture({ store, now: () => now });

    await expect(engine.requestRevision("run-1")).rejects.toThrow(/used up its time limit/i);
    expect(await store.loadRun("run-1")).toEqual(legacy);
    expect(author).not.toHaveBeenCalled();
    expect(critic).not.toHaveBeenCalled();
  });

  it("persists duration accounting through the storage adapter payload", async () => {
    const values = new Map<string, string>();
    const snapshots: RunSnapshotRecordInput[] = [];
    const storage = {
      get: async (key: string) => values.get(key),
      set: async (key: string, value: string) => {
        values.set(key, value);
      },
      appendAuditEvent: async () => undefined,
      listAuditEvents: async () => [],
      saveRunSnapshot: async (input: RunSnapshotRecordInput) => {
        snapshots.push(input);
      },
    };
    const snapshot: RunSnapshot = {
      ...pausedSnapshot(),
      durationAccounting: { activeDurationMs: 123, activeSince: null },
    };

    await createStorageRunStore(storage).saveRun(snapshot);
    const restored = await createStorageRunStore(storage).loadRun("run-1");

    expect(restored).toEqual(snapshot);
    expect(snapshots[0]?.payload).toMatchObject({
      durationAccounting: { activeDurationMs: 123, activeSince: null },
    });
  });

  it("keeps an adjudicated staging snapshot inactive if the second save fails", async () => {
    let now = timestamp;
    const store = new FailOnRunSnapshotSaveStore();
    const fixture = engineFixture({ store, now: () => now });
    await fixture.engine.start(request({ budget: { maxRounds: 3, maxDurationMs: 1_000 } }));
    store.failOnSaveCall = store.saveCalls + 2;

    await expect(
      fixture.engine.requestAdjudicatedRevision("run-1", {
        report: adjudicationReport(),
        decisions: [],
      }),
    ).rejects.toThrow(/second run snapshot save failure/i);

    const staged = await store.loadRun("run-1");
    expect(staged).toMatchObject({
      state: "awaiting-approval",
      currentStep: null,
      durationAccounting: { activeDurationMs: 0, activeSince: null },
      adjudicationRuntime: { pendingRevisionRound: null },
    });

    now = "2026-08-12T11:00:00.000Z";
    const reloaded = engineFixture({ store, now: () => now });
    const waited = await reloaded.engine.resume("run-1", { context: context() });
    expect(waited).toMatchObject({
      state: "awaiting-approval",
      durationAccounting: { activeDurationMs: 0, activeSince: null },
    });
    const revision = await reloaded.engine.requestRevision("run-1");
    expect(revision).toMatchObject({
      state: "revising",
      durationAccounting: { activeDurationMs: 0, activeSince: now },
    });
  });
});

describe("uncapped diagnostic counts", () => {
  function rejectedAuthorError(extra: Record<string, unknown>) {
    return Object.assign(new Error("private rejected proposal"), {
      code: "invalid-response",
      retryable: true,
      failureStage: "factual-invariant-rejection",
      diagnostics: Array.from({ length: 11 }, (_, index) => ({
        code: index < 6 ? "unsupported_claim" : index < 9 ? "missing_evidence" : "custom",
        path: `sections.0.blocks.${index}`,
      })),
      ...extra,
    });
  }

  async function failThenRecover(extra: Record<string, unknown>) {
    let attempts = 0;
    const authorRequests: unknown[] = [];
    const fixture = engineFixture({
      author: async (authorRequest) => {
        authorRequests.push(authorRequest);
        attempts += 1;
        if (attempts === 1) throw rejectedAuthorError(extra);
        return execution(artifact(), "anthropic", "author-test");
      },
    });
    const failed = await fixture.engine.start(request());
    const resumed = await fixture.engine.resume("run-1", { context: context() });
    return { ...fixture, failed, resumed, authorRequests };
  }

  it("records exact counts beside the capped diagnostics without changing retry feedback", async () => {
    const counts = [
      { code: "unsupported_claim", count: 6 },
      { code: "missing_evidence", count: 3 },
      { code: "custom", count: 2 },
    ];
    const counted = await failThenRecover({ diagnosticCounts: counts });
    const uncounted = await failThenRecover({});

    expect(counted.failed.lastError).toMatchObject({
      code: "invalid-response",
      attempt: 1,
      maxAttempts: 3,
      retryable: true,
      failureStage: "factual-invariant-rejection",
    });
    expect(counted.failed.lastError?.diagnostics).toHaveLength(8);
    expect(counted.failed.lastError?.diagnosticCounts).toEqual(counts);
    const { diagnosticCounts: _counts, ...withoutCounts } = counted.failed.lastError ?? {};
    expect(withoutCounts).toEqual(uncounted.failed.lastError);

    expect(counted.resumed.state).toBe("awaiting-approval");
    expect(counted.author).toHaveBeenCalledTimes(2);
    const retryFeedback = (counted.authorRequests[1] as { retryFeedback?: unknown }).retryFeedback;
    expect(retryFeedback).toBeDefined();
    expect(retryFeedback).not.toHaveProperty("diagnosticCounts");
    expect(retryFeedback).toEqual(
      (uncounted.authorRequests[1] as { retryFeedback?: unknown }).retryFeedback,
    );
  });

  it("reads counts from provider error metadata", async () => {
    const { engine } = engineFixture({
      author: async () => {
        throw rejectedAuthorError({
          metadata: { diagnosticCounts: [{ code: "custom", count: 11 }] },
        });
      },
    });

    const failed = await engine.start(request());

    expect(failed.lastError?.diagnosticCounts).toEqual([{ code: "custom", count: 11 }]);
  });

  it("drops invalid count entries individually, never renames them, and keeps the first repeat", async () => {
    const { engine } = engineFixture({
      author: async () => {
        throw rejectedAuthorError({
          diagnosticCounts: [
            { code: "custom", count: 0 },
            { code: "unsupported_claim", count: 6 },
            { code: "candidate secret text!", count: 4 },
            { code: `x${"a".repeat(64)}`, count: 1 },
            { code: "negative", count: -1 },
            { code: "fractional", count: 1.5 },
            { code: "huge", count: 10_000_001 },
            { code: "text", count: "3" },
            { code: "extra", count: 2, message: "private detail" },
            { code: "missing" },
            ["tuple", 2],
            null,
            "custom=2",
            Object.assign(Object.create({ inherited: true }), { code: "proto", count: 2 }),
            { code: "unsupported_claim", count: 9 },
            { code: "missing_evidence", count: 160_000 },
            { code: "custom", count: 2 },
          ],
        });
      },
    });

    const failed = await engine.start(request());

    expect(failed.lastError?.diagnosticCounts).toEqual([
      { code: "missing_evidence", count: 160_000 },
      { code: "unsupported_claim", count: 6 },
      { code: "custom", count: 2 },
    ]);
    const serialized = JSON.stringify(failed);
    expect(serialized).not.toContain("candidate secret text");
    expect(serialized).not.toContain("private detail");
  });

  it("keeps at most 32 counted codes, highest counts first", async () => {
    const counts = Array.from({ length: 40 }, (_, index) => ({
      code: `code_${String(index).padStart(2, "0")}`,
      count: index === 39 ? 5 : 1,
    }));
    const { engine } = engineFixture({
      author: async () => {
        throw rejectedAuthorError({ diagnosticCounts: counts });
      },
    });

    const failed = await engine.start(request());
    const codes = (failed.lastError?.diagnosticCounts ?? []).map((entry) => entry.code);

    expect(codes).toHaveLength(32);
    expect(new Set(codes).size).toBe(32);
    expect(codes[0]).toBe("code_39");
    expect(codes[1]).toBe("code_00");
    expect(codes).not.toContain("code_31");
  });

  it("omits the field when no valid counts remain", async () => {
    for (const diagnosticCounts of [
      undefined,
      [],
      [
        { code: "unsafe code", count: 2 },
        { code: "zero", count: 0 },
      ],
      { custom: 2 },
      "custom=2",
      new Map([["custom", 2]]),
    ]) {
      const { engine } = engineFixture({
        author: async () => {
          throw rejectedAuthorError(diagnosticCounts === undefined ? {} : { diagnosticCounts });
        },
      });

      const failed = await engine.start(request());

      expect(failed.lastError?.diagnostics).toHaveLength(8);
      expect(failed.lastError).not.toHaveProperty("diagnosticCounts");
    }
  });

  it("round-trips persisted counts and resumes a legacy snapshot without them", async () => {
    const values = new Map<string, string>();
    const storage = {
      get: async (key: string) => values.get(key),
      set: async (key: string, value: string) => {
        values.set(key, value);
      },
      appendAuditEvent: async () => undefined,
      listAuditEvents: async () => [],
    };
    const legacyError = {
      code: "invalid-response",
      message: "The provider request failed. You can retry safely.",
      provider: "anthropic",
      modelId: "author-test",
      step: "author" as const,
      attempt: 1,
      maxAttempts: 3,
      retryable: true,
      providerRequestId: null,
      diagnostics: [{ code: "custom", path: "sections.0" }],
    };
    const counted: RunSnapshot = {
      ...pausedSnapshot(),
      state: "provider-error",
      lastError: { ...legacyError, diagnosticCounts: [{ code: "custom", count: 11 }] },
    };

    await createStorageRunStore(storage).saveRun(counted);
    expect(await createStorageRunStore(storage).loadRun("run-1")).toEqual(counted);

    const legacy: RunSnapshot = {
      ...pausedSnapshot(),
      state: "provider-error",
      lastError: legacyError,
    };
    await createStorageRunStore(storage).saveRun(legacy);
    const store = createStorageRunStore(storage);
    const author = vi.fn(async (_request: AuthorRequest) =>
      execution(artifact(), "anthropic", "author-test"),
    );
    const engine = createOrchestrationEngine({
      author: { execute: author },
      critic: { execute: async () => execution({ findings: [] }, "openai", "critic-test") },
      store,
      now: () => timestamp,
    });

    const resumed = await engine.resume("run-1", { context: context() });

    expect(resumed.state).toBe("awaiting-approval");
    expect(author).toHaveBeenCalledTimes(1);
    expect(author.mock.calls[0]?.[0]).toMatchObject({
      retryFeedback: {
        failureCode: "invalid-response",
        diagnostics: [{ code: "custom", path: "sections.0" }],
      },
    });
  });

  it("lists the finding decisions the review recorded in storage, oldest first", async () => {
    const root = await mkdtemp(join(tmpdir(), "draft-loop-finding-decisions-"));
    const storage = openSqliteStorage(join(root, "history.sqlite"));
    try {
      await storage.saveWorkspace({
        id: "workspace-1",
        state: "collecting",
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      await storage.saveContextSnapshot({
        id: "context-1",
        workspaceId: "workspace-1",
        schemaVersion: 1,
        createdAt: timestamp,
        payload: { fixture: true },
      });
      await storage.saveRun({
        id: "run-1",
        workspaceId: "workspace-1",
        contextSnapshotId: "context-1",
        state: "drafting",
        round: 1,
        currentStep: "author",
        budget: { maxRounds: 3 },
        artifactId: null,
        approval: "pending",
        totalCostUsd: 0,
        startedAt: timestamp,
        updatedAt: timestamp,
        lastError: null,
        payload: { fixture: true },
      });
      const decision = (id: string, createdAt: string, payload: JsonValue) =>
        storage.saveDecision({
          id,
          workspaceId: "workspace-1",
          runId: "run-1",
          roundId: null,
          artifactId: null,
          type: "reject-finding",
          rationale: "Candidate decided the finding.",
          actor: "user:desktop",
          createdAt,
          payload,
        });
      await decision("decision-2", "2026-08-12T10:00:02.000Z", {
        action: "finding-decision",
        findingId: "run-1:finding:scope:0:weak-claim",
        decision: "accepted",
      });
      await decision("decision-1", "2026-08-12T10:00:01.000Z", {
        action: "finding-decision",
        findingId: "run-1:finding:scope:0:weak-claim",
        decision: "overridden",
      });
      await decision("decision-3", "2026-08-12T10:00:03.000Z", {
        action: "edit-block",
        blockId: "block-1",
        replacementText: "Edited.",
      });

      expect(await createStorageRunStore(storage).listFindingDecisions?.("run-1")).toEqual([
        { findingId: "run-1:finding:scope:0:weak-claim", decision: "overridden" },
        { findingId: "run-1:finding:scope:0:weak-claim", decision: "accepted" },
      ]);
    } finally {
      await storage.close();
      await rm(root, { recursive: true, force: true });
    }
  });

  it("persists codes that storage key filters reject because codes are values, not keys", async () => {
    const root = await mkdtemp(join(tmpdir(), "draft-loop-diagnostic-counts-"));
    const storage = openSqliteStorage(join(root, "history.sqlite"));
    try {
      await storage.saveWorkspace({
        id: "workspace-1",
        state: "collecting",
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      await storage.saveContextSnapshot({
        id: "context-1",
        workspaceId: "workspace-1",
        schemaVersion: 1,
        createdAt: timestamp,
        payload: { fixture: true },
      });
      const failed: RunSnapshot = {
        ...pausedSnapshot(),
        state: "provider-error",
        lastError: {
          code: "invalid-response",
          message: "The provider request failed. You can retry safely.",
          provider: "anthropic",
          modelId: "author-test",
          step: "author",
          attempt: 1,
          maxAttempts: 3,
          retryable: true,
          providerRequestId: null,
          diagnostics: [{ code: "missing_prompt", path: "sections.0" }],
          diagnosticCounts: [
            { code: "missing_prompt", count: 4 },
            { code: "x_response", count: 2 },
          ],
        },
      };

      await createStorageRunStore(storage).saveRun(failed);

      expect(await createStorageRunStore(storage).loadRun("run-1")).toEqual(failed);
      expect((await storage.getLatestRunSnapshot("run-1"))?.lastError).toMatchObject({
        diagnosticCounts: [
          { code: "missing_prompt", count: 4 },
          { code: "x_response", count: 2 },
        ],
      });
      // The same codes as object keys would be refused by the storage filter.
      await expect(
        createStorageRunStore(storage).saveRun({
          ...failed,
          runId: "run-keyed",
          lastError: { ...failed.lastError, diagnosticCounts: { x_response: 2 } } as never,
        }),
      ).rejects.toThrow(/x_response/u);
    } finally {
      await storage.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("autopilot", () => {
  const blockingFinding = (category: "coverage" | "factuality", code = `critic-${category}`) => ({
    id: `finding-${category}`,
    code,
    category,
    severity: "error" as const,
    message: `A blocking ${category} finding.`,
  });

  function autopilotFixture(
    critic: (request: { readonly round: number }) => Critique,
    author: (request: AuthorRequest) => DraftArtifact = (request) => artifact(request.round),
    autopilot = true,
    store = new InMemoryRunStore(),
  ) {
    const authorAgent = vi.fn(async (request: AuthorRequest) =>
      execution(author(request), "anthropic", "author-test"),
    );
    const criticAgent = vi.fn(async (request: { readonly round: number }) =>
      execution(critic(request), "openai", "critic-test"),
    );
    const engine = createOrchestrationEngine({
      author: { execute: authorAgent },
      critic: { execute: criticAgent },
      store,
      now: () => timestamp,
      autopilot,
    });
    return { engine, author: authorAgent, critic: criticAgent };
  }

  it("pauses after the first round on a blocking finding when autopilot is off", async () => {
    const { engine, author } = autopilotFixture(
      () => ({ findings: [blockingFinding("coverage")] }),
      undefined,
      false,
    );

    const result = await engine.start(request());

    expect(result).toMatchObject({ state: "awaiting-approval", round: 1 });
    expect(author).toHaveBeenCalledOnce();
  });

  // Autopilot only decides blocking findings: a round below the rubric with warnings alone
  // revises on its own whatever the switch says (#2812).
  it("revises a round with only warnings without pausing when autopilot is off", async () => {
    const warning = {
      id: "finding-warning",
      code: "critic-tone",
      category: "coverage" as const,
      severity: "warning" as const,
      message: "A non-blocking finding.",
    };
    // A summary sentence past 45 words keeps clarity below a rubric of 1, so no round is ready.
    const wordy = (request: AuthorRequest): DraftArtifact => {
      const draft = artifact(request.round);
      const [summary, ...rest] = draft.sections;
      const block = summary?.blocks[0];
      if (summary === undefined || block === undefined) throw new Error("fixture changed");
      const text = `${block.text} ${"Reliable delivery of typed services. ".repeat(10)}`;
      return { ...draft, sections: [{ ...summary, blocks: [{ ...block, text }] }, ...rest] };
    };
    const { engine, author } = autopilotFixture(() => ({ findings: [warning] }), wordy, false);
    const base = context();
    const strict = { ...base, readinessRubric: { ...base.readinessRubric, clarity: 1 } };

    const result = await engine.start(request({ context: strict, budget: { maxRounds: 2 } }));

    expect(author).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ state: "awaiting-approval", round: 2 });
    const events = await engine.events("run-1");
    expect(events.some((event) => event.details?.reason === "autopilot")).toBe(false);
  });

  it("revises through blocking findings up to the round limit and passes them to the author", async () => {
    // A different finding each round is a near-miss, never a persisting finding.
    const { engine, author } = autopilotFixture((request) => ({
      findings: [blockingFinding("coverage", `critic-coverage-${request.round}`)],
    }));

    const result = await engine.start(request({ budget: { maxRounds: 3 } }));

    expect(result).toMatchObject({ state: "awaiting-approval", round: 3, currentStep: null });
    expect(result.artifact?.version).toBe(3);
    expect(author).toHaveBeenCalledTimes(3);
    expect(author.mock.calls[1]?.[0].findings).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "finding-coverage" })]),
    );
    const events = await engine.events("run-1");
    expect(
      events.filter((event) => event.details?.reason === "autopilot").map((event) => event.round),
    ).toEqual([2, 3]);
    expect(events.at(-1)?.details).toMatchObject({
      to: "awaiting-approval",
      reason: "blocked-findings",
    });
  });

  it("pauses for the candidate when the same blocking finding persists for two rounds", async () => {
    const { engine, author } = autopilotFixture(() => ({
      findings: [blockingFinding("coverage")],
    }));

    const result = await engine.start(request({ budget: { maxRounds: 4 } }));

    expect(result).toMatchObject({ state: "awaiting-approval", round: 2, currentStep: null });
    expect(author).toHaveBeenCalledTimes(2);
    expect(result.latestEvaluation).toMatchObject({
      stopReason: "persisting-findings",
      persistingFindingIdentities: ["critic-coverage|artifact|artifact"],
    });
    expect((await engine.events("run-1")).at(-1)?.details).toMatchObject({
      to: "awaiting-approval",
      reason: "persisting-findings",
      persistingFindings: "critic-coverage|artifact|artifact",
    });
  });

  // The candidate decides every finding of the previous round, as the review records it.
  class DecidingStore extends InMemoryRunStore {
    public constructor(private readonly decision: string) {
      super();
    }

    public override async listFindingDecisions(runId: string) {
      const run = await this.loadRun(runId);
      return (run?.latestEvaluation?.blockingFindingRefs ?? []).map(({ findingId }) => ({
        findingId,
        decision: this.decision,
      }));
    }
  }

  it("does not pause again on a blocking finding the candidate overrode", async () => {
    const { engine, author } = autopilotFixture(
      () => ({ findings: [blockingFinding("coverage")] }),
      undefined,
      true,
      new DecidingStore("overridden"),
    );

    const result = await engine.start(request({ budget: { maxRounds: 3 } }));

    expect(result.round).toBe(3);
    expect(author).toHaveBeenCalledTimes(3);
    expect(result.latestEvaluation?.stopReason).toBe("blocked-findings");
  });

  it("pauses on a blocking finding the candidate accepted that persists", async () => {
    const { engine, author } = autopilotFixture(
      () => ({ findings: [blockingFinding("coverage")] }),
      undefined,
      true,
      new DecidingStore("accepted"),
    );

    const result = await engine.start(request({ budget: { maxRounds: 4 } }));

    expect(result.round).toBe(2);
    expect(author).toHaveBeenCalledTimes(2);
    expect(result.latestEvaluation?.stopReason).toBe("persisting-findings");
  });

  it("does not pause when a persisting finding changes its target between rounds", async () => {
    const { engine, author } = autopilotFixture((request) => ({
      findings: [
        {
          ...blockingFinding("coverage"),
          // The same code on a different requirement is a different identity.
          requirementId: `requirement-${request.round}`,
        },
      ],
    }));

    const result = await engine.start(request({ budget: { maxRounds: 3 } }));

    expect(result.round).toBe(3);
    expect(author).toHaveBeenCalledTimes(3);
    expect(result.latestEvaluation?.stopReason).toBe("blocked-findings");
  });

  it("stops at the round limit with the persisting reason when the finding persists on the last round", async () => {
    const { engine, author } = autopilotFixture(() => ({
      findings: [blockingFinding("coverage")],
    }));

    const result = await engine.start(request({ budget: { maxRounds: 2 } }));

    expect(result).toMatchObject({ state: "awaiting-approval", round: 2 });
    expect(author).toHaveBeenCalledTimes(2);
    expect(result.latestEvaluation?.stopReason).toBe("persisting-findings");
  });

  it("stops early with consensus-ready once the blocking findings are resolved", async () => {
    const { engine, author } = autopilotFixture((request) => ({
      findings: request.round === 1 ? [blockingFinding("coverage")] : [],
    }));

    const result = await engine.start(request({ budget: { maxRounds: 4 } }));

    expect(result).toMatchObject({ state: "awaiting-approval", round: 2 });
    expect(author).toHaveBeenCalledTimes(2);
    expect(result.latestEvaluation).toMatchObject({ ready: true, stopReason: "consensus-ready" });
    expect((await engine.events("run-1")).at(-1)?.details).toMatchObject({
      to: "awaiting-approval",
      reason: "consensus-ready",
    });
  });

  it("keeps the plain ready reason when nothing was blocking before", async () => {
    const { engine } = autopilotFixture(() => ({ findings: [] }));

    const result = await engine.start(request());

    expect(result.latestEvaluation?.stopReason).toBe("ready");
    expect(result.autopilotPause).toBeNull();
  });

  it("pauses on a blocking factuality finding before the round limit", async () => {
    const { engine, author } = autopilotFixture((request) => ({
      findings: [blockingFinding(request.round === 2 ? "factuality" : "coverage")],
    }));

    const result = await engine.start(request({ budget: { maxRounds: 4 } }));

    expect(result).toMatchObject({ state: "awaiting-approval", round: 2 });
    expect(author).toHaveBeenCalledTimes(2);
    expect((await engine.events("run-1")).at(-1)?.details).toMatchObject({
      to: "awaiting-approval",
      reason: "autopilot-conflict",
    });
    expect(result.autopilotPause).toBe("conflict");
  });

  it("revises once on a factuality finding that the revision clears", async () => {
    const { engine, author } = autopilotFixture((request) => ({
      findings: request.round === 1 ? [blockingFinding("factuality")] : [],
    }));

    const result = await engine.start(request({ budget: { maxRounds: 4 } }));

    expect(result).toMatchObject({ state: "awaiting-approval", round: 2 });
    expect(author).toHaveBeenCalledTimes(2);
    expect(result.autopilotPause).toBeNull();
  });

  it("pauses on a disputed claim that one revision did not settle", async () => {
    const { engine, author } = autopilotFixture(
      () => ({ findings: [blockingFinding("coverage")] }),
      (request) => {
        const draft = artifact(request.round);
        const claim = draft.claims[0];
        if (claim === undefined) throw new Error("the artifact fixture is incomplete");
        claim.status = "disputed";
        return draft;
      },
    );

    const result = await engine.start(request({ budget: { maxRounds: 4 } }));

    expect(result).toMatchObject({ state: "awaiting-approval", round: 2 });
    expect(author).toHaveBeenCalledTimes(2);
  });

  it("still stops as soon as the draft is ready", async () => {
    const { engine, author } = autopilotFixture(() => ({ findings: [] }));

    const result = await engine.start(request());

    expect(result).toMatchObject({ state: "awaiting-approval", round: 1 });
    expect(result.latestEvaluation?.ready).toBe(true);
    expect(author).toHaveBeenCalledOnce();
  });
});

describe("coverage judgement", () => {
  const coveragePlan: CoverageJudgementPlan = {
    assessments: [
      {
        requirementId: "requirement-1",
        status: "needs-judgement",
        basis: "semantic-candidate",
        evidence: [{ blockId: "experience-block-1", score: 0.8 }],
        rationale:
          "Possibly covered with different wording; needs judgement against the cited blocks.",
      },
      {
        requirementId: "requirement-2",
        status: "covered",
        basis: "lexical",
        evidence: [{ blockId: "summary-block-1" }],
        rationale: "Covered by deterministic token matching.",
      },
    ],
    requests: [{ requirementId: "requirement-1", candidateBlockIds: ["experience-block-1"] }],
  };
  const satisfied = {
    requirementId: "requirement-1",
    verdict: "satisfied" as const,
    citedBlockIds: ["experience-block-1"],
    rationale: "The block states the required experience.",
  };

  function judged(
    planner: CoverageJudgementPlanner | undefined,
    output: Critique = { findings: [] },
  ) {
    return engineFixture({
      critic: async () => execution(output, "openai", "critic-test"),
      ...(planner === undefined ? {} : { coverageJudgement: planner }),
    });
  }

  it("sends the requests, applies the verdicts and records them with the critic execution", async () => {
    const planner = { plan: vi.fn(async () => coveragePlan) };
    const { engine, critic } = judged(planner, {
      findings: [],
      coverageJudgements: [satisfied],
      coverageJudgementInstructionsVersion: "coverage-judgement-v1",
    });

    const result = await engine.start(request());

    expect(planner.plan).toHaveBeenCalledOnce();
    expect(critic).toHaveBeenCalledOnce();
    expect(critic.mock.calls[0]?.[0]).toMatchObject({
      coverageJudgementRequests: coveragePlan.requests,
    });
    const record = result.executionHistory.find((entry) => entry.step === "critic");
    expect(record?.provider).toBe("openai");
    expect(record?.modelId).toBe("critic-test");
    expect(record?.coverageJudgement).toMatchObject({
      instructionsVersion: "coverage-judgement-v1",
      summary: { judged: 1, satisfied: 1, notSatisfied: 0, invalid: 0, unanswered: 0 },
    });
    expect(record?.coverageJudgement?.assessments).toEqual([
      {
        requirementId: "requirement-1",
        status: "covered",
        basis: "judgement",
        evidence: [{ blockId: "experience-block-1", score: 0.8 }],
        rationale: satisfied.rationale,
      },
      coveragePlan.assessments[1],
    ]);
  });

  it("emits a content-free event with only the summary counts", async () => {
    const { engine } = judged(
      { plan: async () => coveragePlan },
      { findings: [], coverageJudgements: [satisfied] },
    );

    await engine.start(request());

    const events = (await engine.events("run-1")).filter(
      (event) => event.type === "coverage.judged",
    );
    expect(events).toHaveLength(1);
    expect(events[0]?.details).toEqual({
      executionId: "run-1:1:critic:attempt:1",
      requested: 1,
      instructionsVersion: null,
      judged: 1,
      satisfied: 1,
      notSatisfied: 0,
      invalid: 0,
      unanswered: 0,
    });
    expect(JSON.stringify(events[0])).not.toContain(satisfied.rationale);
  });

  it("records unanswered requests without changing the findings or readiness", async () => {
    const baseline = await judged(undefined).engine.start(request());
    const result = await judged({ plan: async () => coveragePlan }).engine.start(request());

    const record = result.executionHistory.find((entry) => entry.step === "critic");
    expect(record?.coverageJudgement?.summary).toMatchObject({ judged: 0, unanswered: 1 });
    expect(record?.coverageJudgement?.assessments[0]?.status).toBe("needs-judgement");
    expect(result.findings).toEqual(baseline.findings);
    expect(result.state).toBe(baseline.state);
    expect(result.latestEvaluation).toEqual(baseline.latestEvaluation);
    expect(result.scoreHistory).toEqual(baseline.scoreHistory);
  });

  it.each<[string, CoverageJudgementPlanner | undefined]>([
    ["absent", undefined],
    ["unavailable", { plan: async () => undefined }],
    [
      "throwing",
      {
        plan: async () => {
          throw new Error("planner failed");
        },
      },
    ],
    ["asking for nothing", { plan: async () => ({ ...coveragePlan, requests: [] }) }],
  ])(
    "leaves the critic request and record unchanged when the planner is %s",
    async (_name, planner) => {
      const baseline = await judged(undefined).engine.start(request());
      const { engine, critic } = judged(planner);

      const result = await engine.start(request());

      const sent = critic.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(Object.keys(sent)).not.toContain("coverageJudgementRequests");
      const record = result.executionHistory.find((entry) => entry.step === "critic");
      expect(record).not.toHaveProperty("coverageJudgement");
      expect((await engine.events("run-1")).map((event) => event.type)).not.toContain(
        "coverage.judged",
      );
      expect(result.findings).toEqual(baseline.findings);
      expect(result.state).toBe(baseline.state);
    },
  );

  it("does not consult the planner for the author step", async () => {
    const planner = { plan: vi.fn(async () => coveragePlan) };
    const { engine, author } = judged(planner);

    await engine.start(request());

    expect(author).toHaveBeenCalledOnce();
    expect(planner.plan).toHaveBeenCalledTimes(1);
  });
});
