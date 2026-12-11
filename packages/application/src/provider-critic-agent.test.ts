import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import { CallCostBudgetError } from "@draft-loop/orchestrator";
import {
  type JsonObject,
  type ModelRequest,
  type ModelResponse,
  ProviderAdapterError,
} from "@draft-loop/providers";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it, vi } from "vitest";

import { worstCallCostUsd } from "./call-cost-guard.js";
import { coverageJudgementInstructions } from "./critic-adjudication.js";
import { critiqueOutputSchemaWithCoverageJudgements } from "./critic-critique-contract.js";
import { omittedAccomplishmentCode } from "./critic-omission.js";
import {
  ledgerOmissionCheckSystemPrompt,
  maximumOmissionCheckSliceChunks,
  omissionCheckOutputSchema,
  omissionCheckSystemPrompt,
} from "./critic-omission-check.js";
import type { LedgerOmissionEntry } from "./cv-selection-author-input.js";
import { defaultModelProfileRegistry } from "./model-profiles.js";
import { createProviderCriticAgent } from "./provider-critic-agent.js";
import { criticOutputBudget } from "./run-model-profiles.js";

// The model-facing artifact projection is covered elsewhere; here only the request layout matters.
vi.mock("./provider-artifact-input.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  modelFacingArtifactWithEvidenceTable: (artifact: DraftArtifact) => artifact,
  modelFacingArtifactWithCompactEvidenceTable: (
    artifact: DraftArtifact,
    _context: unknown,
    retrievedEvidence: readonly { readonly id: string }[],
  ) => ({ ...artifact, compactFor: retrievedEvidence.map(({ id }) => id) }),
}));

const evidence: readonly ScoredEvidenceChunk[] = [0, 1].map((ordinal) => ({
  id: `chunk-${ordinal}`,
  workspaceId: "workspace",
  sourceId: "source",
  ordinal,
  lineStart: ordinal + 1,
  lineEnd: ordinal + 1,
  checksum: "b".repeat(64),
  text: `Built TypeScript tools in 202${ordinal}.`,
  rank: ordinal,
}));

const context = {
  id: "context",
  language: "en",
  requirements: [{ id: "requirement", text: "TypeScript tools", priority: "critical" }],
  modelConfiguration: {
    author: { company: "anthropic", modelId: "a", role: "author" },
    critic: {
      company: "openai",
      modelId: "c",
      role: "critic",
      promptTemplateVersion: "cli-critic-v5",
    },
  },
} as unknown as ContextSnapshot;

const artifact = {
  sections: [{ id: "experience", blocks: [{ id: "block-1", text: "Built TypeScript tools." }] }],
} as unknown as DraftArtifact;

/** Records each request and answers with the shared format's output, coverage list included. */
function recordingCritic(requests: ModelRequest<JsonObject>[], runContext = context) {
  return createProviderCriticAgent({
    context: runContext,
    promptContext: runContext,
    dataPolicy: () => ({}) as ModelRequest<JsonObject>["dataPolicy"],
    criticCompany: "openai",
    criticModel: "c",
    userError: (message) => new Error(message),
    createAdapter: async () => ({
      execute: async (request: ModelRequest<JsonObject>) => {
        requests.push(request);
        return {
          output: { findings: [], coverageJudgements: [] },
          provider: "openai",
          modelId: "c",
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
          cost: { estimatedUsd: 0 },
        } as unknown as ModelResponse<JsonObject>;
      },
    }),
  });
}

const critique = (round: number, coverageJudgementRequests?: readonly object[]) => ({
  executionId: `run:critic:${round}`,
  runId: "run",
  round,
  artifact,
  deterministicFindings: [],
  retrievedEvidence: evidence,
  ...(coverageJudgementRequests === undefined ? {} : { coverageJudgementRequests }),
});

describe("provider critic agent", () => {
  it("gives every critique of a run the same cached prefix and output format", async () => {
    const requests: ModelRequest<JsonObject>[] = [];
    const critic = recordingCritic(requests);
    const first = await critic.execute(critique(1) as never);
    await critic.execute(
      critique(2, [{ requirementId: "requirement", candidateBlockIds: ["block-1"] }]) as never,
    );

    const [plain, judged] = requests;
    for (const request of [plain, judged]) {
      expect(request?.outputSchema).toBe(critiqueOutputSchemaWithCoverageJudgements);
      expect(request?.promptCache?.stableInputMembers).toBe(3);
      expect(Object.keys(request?.input ?? {}).slice(0, 3)).toEqual([
        "context",
        "retrievedEvidence",
        "achievementPlan",
      ]);
    }
    expect(judged?.promptCache?.systemPrompt).toBe(plain?.promptCache?.systemPrompt);
    expect(plain?.promptCache?.callInstructions).toBe("");
    expect(judged?.promptCache?.callInstructions).toBe(coverageJudgementInstructions);
    // A provider without a cache still gets the whole prompt for the call.
    expect(plain?.systemPrompt).toBe(plain?.promptCache?.systemPrompt);
    expect(judged?.systemPrompt).toContain(coverageJudgementInstructions);

    // The shared format's empty coverage list is not recorded for a critique that judged none.
    expect(first.output).not.toHaveProperty("coverageJudgements");
  });

  it("sends the compact evidence table from critic v6 on, citing retrieved chunks (#1986)", async () => {
    const v6 = {
      ...context,
      modelConfiguration: {
        ...context.modelConfiguration,
        critic: { ...context.modelConfiguration.critic, promptTemplateVersion: "cli-critic-v6" },
      },
    } as ContextSnapshot;
    const requests: ModelRequest<JsonObject>[] = [];
    await recordingCritic(requests, v6).execute(critique(1) as never);
    await recordingCritic(requests).execute(critique(1) as never);

    const [compact, full] = requests;
    expect(compact?.input.artifact).toMatchObject({ compactFor: ["chunk-0", "chunk-1"] });
    expect(compact?.systemPrompt).toContain("reference-table-v2");
    expect(full?.input.artifact).not.toHaveProperty("compactFor");
    expect(full?.systemPrompt).not.toContain("reference-table-v2");
  });

  describe("omission check (critic v9, #2039)", () => {
    const v9 = {
      ...context,
      modelConfiguration: {
        ...context.modelConfiguration,
        critic: { ...context.modelConfiguration.critic, promptTemplateVersion: "cli-critic-v9" },
      },
    } as ContextSnapshot;
    const plan = {
      themes: [
        {
          title: "TypeScript tooling",
          rationale: "Central.",
          requirementIds: ["requirement"],
          evidenceChunkIds: ["chunk-1"],
          gap: false,
        },
      ],
      leads: { summaryAngle: "Tooling", coreAreas: [{ text: "Tools", themeRank: 1 }] },
      cuts: [],
    };
    const omission = {
      chunkId: "chunk-1",
      themeId: "theme-1",
      accomplishment: "Built TypeScript tools in 2021",
      role: "Engineer",
      status: "left-out",
      move: "Add it to the experience section.",
    };
    const response = (output: JsonObject, estimatedUsd: number | null, inputTokens: number) =>
      ({
        output,
        provider: "openai",
        modelId: "c",
        usage: {
          inputTokens,
          outputTokens: 10,
          totalTokens: inputTokens + 10,
          cachedInputTokens: 5,
        },
        cost: { estimatedUsd },
      }) as unknown as ModelResponse<JsonObject>;

    /** Answers the check with one omission and the critique with the given findings. */
    function twoCallCritic(
      requests: ModelRequest<JsonObject>[],
      findings: readonly JsonObject[],
      remainingCostUsd?: number,
    ) {
      const critic = createProviderCriticAgent({
        context: v9,
        promptContext: v9,
        dataPolicy: () => ({}) as ModelRequest<JsonObject>["dataPolicy"],
        criticCompany: "openai",
        criticModel: "c",
        userError: (message) => new Error(message),
        createAdapter: async () => ({
          execute: async (request: ModelRequest<JsonObject>) => {
            requests.push(request);
            return request.outputName === "omission_check"
              ? response({ omissions: [omission] }, 0.1, 100)
              : response({ findings, coverageJudgements: [] }, 0.5, 1000);
          },
        }),
      });
      return critic.execute({
        ...critique(1),
        applicationPlan: plan,
        ...(remainingCostUsd === undefined ? {} : { remainingCostUsd }),
      } as never);
    }

    it("asks the check first, with the CV text and the theme chunks only, then the critique", async () => {
      const requests: ModelRequest<JsonObject>[] = [];
      const execution = await twoCallCritic(requests, [
        { id: "f1", code: "quality-x", category: "quality", severity: "warning", message: "m" },
        {
          id: "f2",
          code: omittedAccomplishmentCode,
          category: "coverage",
          severity: "error",
          message: "the critique's own omission",
        },
      ]);

      const [check, critiqueCall] = requests;
      expect(check?.outputName).toBe("omission_check");
      expect(check?.systemPrompt).toBe(omissionCheckSystemPrompt);
      expect(check?.outputSchema).toBe(omissionCheckOutputSchema);
      expect(check?.promptCache).toBeUndefined();
      // The selected profile's budget, like every critic call: an adapter refuses any other (#2044).
      expect(check?.maxOutputTokens).toBe(criticOutputBudget(v9.modelConfiguration.critic));
      expect(check?.maxOutputTokens).toBe(critiqueCall?.maxOutputTokens);
      expect(check?.input).toEqual({
        cv: "## undefined\nBuilt TypeScript tools.",
        themes: [{ id: "theme-1", title: "TypeScript tooling", requirementIds: ["requirement"] }],
        cuts: [],
        chunks: [{ id: "chunk-1", themeIds: ["theme-1"], text: "Built TypeScript tools in 2021." }],
      });
      expect(critiqueCall?.outputName).toBe("draft_critique");
      expect(critiqueCall?.systemPrompt).not.toContain("omission");

      // The check's answers replace the critique's own omission findings, and both calls are billed.
      expect(execution.output.findings).toEqual([
        { id: "f1", code: "quality-x", category: "quality", severity: "warning", message: "m" },
        {
          id: "omission-1",
          code: omittedAccomplishmentCode,
          category: "coverage",
          severity: "error",
          message:
            'The CV left out "Built TypeScript tools in 2021" (chunk-1, Engineer; serves theme-1 TypeScript tooling). Move: Add it to the experience section.',
        },
      ]);
      expect(execution).toMatchObject({
        inputTokens: 1100,
        outputTokens: 20,
        totalTokens: 1120,
        cachedInputTokens: 10,
        estimatedUsd: 0.6,
      });
    });

    it("skips the check when the run has nothing to compare, and on earlier critic versions", async () => {
      const requests: ModelRequest<JsonObject>[] = [];
      const critic = createProviderCriticAgent({
        context: v9,
        promptContext: v9,
        dataPolicy: () => ({}) as ModelRequest<JsonObject>["dataPolicy"],
        criticCompany: "openai",
        criticModel: "c",
        userError: (message) => new Error(message),
        createAdapter: async () => ({
          execute: async (request: ModelRequest<JsonObject>) => {
            requests.push(request);
            return response({ findings: [], coverageJudgements: [] }, 0.5, 1000);
          },
        }),
      });
      // No plan, and no critical or high requirement with an achievement: nothing to compare.
      const execution = await critic
        .execute({
          ...critique(1),
          retrievedEvidence: [],
        } as never)
        .catch((error: Error) => error);
      expect(execution).toBeInstanceOf(Error); // no evidence at all refuses the critique itself
      requests.length = 0;
      await recordingCritic(requests).execute({ ...critique(1), applicationPlan: plan } as never);
      expect(requests.map(({ outputName }) => outputName)).toEqual(["draft_critique"]);
    });

    it("carries the check's bill on the error when the guard then refuses the critique", async () => {
      const requests: ModelRequest<JsonObject>[] = [];
      const priced = defaultModelProfileRegistry.resolve("standard-anthropic-critic", 1, "critic");
      const v9Priced = {
        ...v9,
        modelConfiguration: {
          ...v9.modelConfiguration,
          critic: {
            ...v9.modelConfiguration.critic,
            company: priced.provider,
            modelId: priced.modelId,
            profile: priced,
          },
        },
      } as ContextSnapshot;
      const critic = createProviderCriticAgent({
        context: v9Priced,
        promptContext: v9Priced,
        dataPolicy: () => ({}) as ModelRequest<JsonObject>["dataPolicy"],
        criticCompany: priced.provider,
        criticModel: priced.modelId,
        userError: (message) => new Error(message),
        createAdapter: async () => ({
          execute: async (request: ModelRequest<JsonObject>) => {
            requests.push(request);
            return response({ omissions: [omission] }, 0.1, 100);
          },
        }),
      });
      await critic
        .execute({ ...critique(1), applicationPlan: plan } as never)
        .catch(() => undefined);
      // Enough for the check's worst case once, not for the critique after it: the critique's
      // prompt is larger and it carries the same output budget.
      const check = requests[0];
      const worstCheck = worstCallCostUsd(check as ModelRequest<JsonObject>);
      expect(worstCheck).toBeGreaterThan(0);
      requests.length = 0;
      const error = await critic
        .execute({
          ...critique(1),
          applicationPlan: plan,
          remainingCostUsd: (worstCheck ?? 0) + 0.05,
        } as never)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(CallCostBudgetError);
      expect(requests.map(({ outputName }) => outputName)).toEqual(["omission_check"]);
      expect(requests[0]?.maxOutputTokens).toBe(priced.runtime.maxOutputTokens);
      expect((error as { billed?: unknown }).billed).toEqual({
        usage: { inputTokens: 100, outputTokens: 10, totalTokens: 110, cachedInputTokens: 5 },
        cost: { estimatedUsd: 0.1 },
      });
    });
  });
});

describe("omission check over every chunk (critic v10, #2046)", () => {
  const v10 = {
    ...context,
    modelConfiguration: {
      ...context.modelConfiguration,
      critic: { ...context.modelConfiguration.critic, promptTemplateVersion: "cli-critic-v10" },
    },
  } as ContextSnapshot;
  const many: readonly ScoredEvidenceChunk[] = Array.from(
    { length: maximumOmissionCheckSliceChunks + 2 },
    (_, ordinal) => ({ ...(evidence[0] as ScoredEvidenceChunk), id: `chunk-${ordinal}`, ordinal }),
  );
  const plan = {
    themes: [
      {
        title: "TypeScript tooling",
        rationale: "Central.",
        requirementIds: ["requirement"],
        evidenceChunkIds: ["chunk-1"],
        gap: false,
      },
    ],
    leads: { summaryAngle: "Tooling", coreAreas: [{ text: "Tools", themeRank: 1 }] },
    cuts: [],
  };
  const omission = (chunkId: string, accomplishment = `Built tools (${chunkId})`) => ({
    chunkId,
    themeId: "theme-1",
    accomplishment,
    role: "Engineer",
    status: "left-out",
    move: "Add it to the experience section.",
  });
  const response = (output: JsonObject, estimatedUsd: number, inputTokens: number) =>
    ({
      output,
      provider: "openai",
      modelId: "c",
      usage: { inputTokens, outputTokens: 10, totalTokens: inputTokens + 10, cachedInputTokens: 5 },
      cost: { estimatedUsd },
    }) as unknown as ModelResponse<JsonObject>;

  /** One check call per slice, answered from the slice's chunks, then the critique. */
  function slicedCritic(
    requests: ModelRequest<JsonObject>[],
    refuse: (call: number) => boolean = () => false,
    runContext: ContextSnapshot = v10,
    ledgerEntries?: () => readonly LedgerOmissionEntry[],
  ) {
    return createProviderCriticAgent({
      context: runContext,
      promptContext: runContext,
      ...(ledgerEntries === undefined ? {} : { ledgerEntries }),
      dataPolicy: () => ({}) as ModelRequest<JsonObject>["dataPolicy"],
      criticCompany: "openai",
      criticModel: "c",
      userError: (message) => new Error(message),
      createAdapter: async () => ({
        execute: async (request: ModelRequest<JsonObject>) => {
          requests.push(request);
          if (refuse(requests.length)) throw new CallCostBudgetError(1, 0);
          if (request.outputName !== "omission_check") {
            return response(
              {
                findings: [
                  {
                    id: "f2",
                    code: omittedAccomplishmentCode,
                    category: "coverage",
                    severity: "error",
                    message: "the critique's own omission",
                  },
                ],
                coverageJudgements: [],
              },
              0.5,
              1000,
            );
          }
          const chunks = (request.input.chunks as { id: string }[]).map(({ id }) => id);
          return response(
            {
              omissions: chunks.includes("chunk-1")
                ? [
                    omission("chunk-1"),
                    omission("chunk-5"),
                    omission("chunk-1", "built tools (chunk-1)."),
                    omission("chunk-7"),
                  ]
                : [omission("chunk-33"), omission("chunk-33", "Built tools (chunk-33)!")],
            },
            0.1,
            100,
          );
        },
      }),
    });
  }

  it("checks every slice first, merges the answers and lets each of them block", async () => {
    const requests: ModelRequest<JsonObject>[] = [];
    const execution = await slicedCritic(requests).execute({
      ...critique(1),
      retrievedEvidence: many,
      applicationPlan: plan,
    } as never);

    expect(requests.map(({ outputName }) => outputName)).toEqual([
      "omission_check",
      "omission_check",
      "draft_critique",
    ]);
    const [first, second] = requests;
    const sent = (request: ModelRequest<JsonObject> | undefined) =>
      (request?.input.chunks as { id: string; themeIds: string[] }[]) ?? [];
    expect(sent(first)).toHaveLength(maximumOmissionCheckSliceChunks);
    expect(sent(second).map(({ id }) => id)).toEqual(["chunk-32", "chunk-33"]);
    expect(sent(first)[1]).toMatchObject({ id: "chunk-1", themeIds: ["theme-1"] });
    expect(sent(first)[5]).toMatchObject({ id: "chunk-5", themeIds: [] });
    expect(second?.input.themes).toEqual(first?.input.themes);
    expect(second?.input.cv).toBe(first?.input.cv);
    for (const request of [first, second]) {
      expect(request?.maxOutputTokens).toBe(criticOutputBudget(v10.modelConfiguration.critic));
      expect(request?.promptCache).toBeUndefined();
    }

    // Four distinct omissions over two slices, all blocking; the critique's own one is dropped.
    expect(execution.output.findings.map(({ id, code, severity }) => [id, code, severity])).toEqual(
      ["omission-1", "omission-2", "omission-3", "omission-4"].map((id) => [
        id,
        omittedAccomplishmentCode,
        "error",
      ]),
    );
    expect(
      execution.output.findings.map(({ message }) => /\((chunk-\d+), Engineer/u.exec(message)?.[1]),
    ).toEqual(["chunk-1", "chunk-5", "chunk-7", "chunk-33"]);
    // Both slices and the critique are billed on the record.
    expect(execution).toMatchObject({
      inputTokens: 1200,
      outputTokens: 30,
      totalTokens: 1230,
      cachedInputTokens: 15,
      estimatedUsd: 0.7,
    });
  });

  it("also reads the ledger entries the draft does not carry on critic v13 (#3583)", async () => {
    const v13 = {
      ...v10,
      modelConfiguration: {
        ...v10.modelConfiguration,
        critic: { ...v10.modelConfiguration.critic, promptTemplateVersion: "cli-critic-v13" },
      },
    } as ContextSnapshot;
    const ledgerEntry = (id: string, value: string, role: string): LedgerOmissionEntry => ({
      id,
      action: { basis: "inferred", value, readsFrom: { entryIds: [], factIds: ["f"] } },
      role,
      text: value,
    });
    const requests: ModelRequest<JsonObject>[] = [];
    await slicedCritic(
      requests,
      () => false,
      v13,
      () => [
        ledgerEntry("e1", "Built TypeScript tools", "Engineer"),
        ledgerEntry(
          "e2",
          "Negotiated the hosting contract with three vendors",
          "Lead, Fictional Co",
        ),
      ],
    ).execute({
      ...critique(1),
      artifact: { ...artifact, claims: [] },
      retrievedEvidence: many.slice(0, 2),
      applicationPlan: plan,
    } as never);

    const check = requests[0];
    expect(check?.systemPrompt).toBe(ledgerOmissionCheckSystemPrompt);
    expect(check?.systemPrompt).toContain("A chunk whose id starts with ledger:");
    const chunks = (check?.input.chunks ?? []) as { id: string }[];
    expect(chunks.map(({ id }) => id)).toEqual(["chunk-0", "chunk-1", "ledger:e2"]);
    expect(chunks[2]).toEqual({
      id: "ledger:e2",
      themeIds: [],
      text: "Lead, Fictional Co: Negotiated the hosting contract with three vendors",
    });
  });

  it("blocks on the most job-relevant three on critic v13, not on the first slice's (#3768)", async () => {
    const v13 = {
      ...v10,
      modelConfiguration: {
        ...v10.modelConfiguration,
        critic: { ...v10.modelConfiguration.critic, promptTemplateVersion: "cli-critic-v13" },
      },
    } as ContextSnapshot;
    const execution = await slicedCritic([], () => false, v13).execute({
      ...critique(1),
      retrievedEvidence: many,
      applicationPlan: plan,
    } as never);

    // The chunk the plan cites leads, then each slice's first answer before any second one.
    expect(
      execution.output.findings.map(({ message, severity }) => [
        /\((chunk-\d+), Engineer/u.exec(message)?.[1],
        severity,
      ]),
    ).toEqual([
      ["chunk-1", "error"],
      ["chunk-33", "error"],
      ["chunk-5", "error"],
      ["chunk-7", "warning"],
    ]);
  });

  describe("every terminal error carries the step's settled calls once (#3788)", () => {
    const priced = (calls: readonly number[]) => ({
      inputTokens: 100 * calls.length,
      estimatedUsd: calls.reduce((sum, usd) => sum + usd, 0),
    });
    /** Two check slices billed $0.02 and $0.03, then the critique as `final` decides. */
    function failingCritic(
      final: (request: ModelRequest<JsonObject>) => ModelResponse<JsonObject>,
    ) {
      const requests: ModelRequest<JsonObject>[] = [];
      const agent = createProviderCriticAgent({
        context: v10,
        promptContext: v10,
        dataPolicy: () => ({}) as ModelRequest<JsonObject>["dataPolicy"],
        criticCompany: "openai",
        criticModel: "c",
        userError: (message) => new Error(message),
        createAdapter: async () => ({
          execute: async (request: ModelRequest<JsonObject>) => {
            requests.push(request);
            if (request.outputName !== "omission_check") return final(request);
            const slice = requests.filter(({ outputName }) => outputName === "omission_check");
            return response({ omissions: [] }, slice.length === 1 ? 0.02 : 0.03, 100);
          },
        }),
      });
      const run = () =>
        agent
          .execute({ ...critique(1), retrievedEvidence: many, applicationPlan: plan } as never)
          .catch((caught: unknown) => caught);
      return { run, requests };
    }
    const billedOf = (error: unknown) =>
      (error as { billed?: { usage: { inputTokens: number }; cost: { estimatedUsd: number } } })
        .billed;

    it("adds the checks' spend to an invalid critique's own bill", async () => {
      const error = await failingCritic(() =>
        response({ findings: "not a list" }, 0.04, 100),
      ).run();
      expect(error).toBeInstanceOf(ProviderAdapterError);
      expect((error as ProviderAdapterError).code).toBe("invalid-response");
      expect((error as ProviderAdapterError).retryable).toBe(true);
      expect(billedOf(error)?.usage.inputTokens).toBe(priced([0.02, 0.03, 0.04]).inputTokens);
      expect(billedOf(error)?.cost.estimatedUsd).toBeCloseTo(0.09);
    });

    it("keeps the checks' spend on a refused or unbilled final call", async () => {
      const refused = await failingCritic(() => {
        throw new CallCostBudgetError(1, 0);
      }).run();
      expect(refused).toBeInstanceOf(CallCostBudgetError);
      expect(billedOf(refused)?.cost.estimatedUsd).toBeCloseTo(0.05);
      const unbilled = await failingCritic(() => {
        throw new ProviderAdapterError("openai", "transient", "down", { retryable: true });
      }).run();
      expect((unbilled as ProviderAdapterError).code).toBe("transient");
      expect(billedOf(unbilled)?.cost.estimatedUsd).toBeCloseTo(0.05);
    });

    it("adds a billed provider failure's own usage once", async () => {
      const error = await failingCritic(() => {
        throw new ProviderAdapterError("openai", "invalid-response", "cut off", {
          retryable: true,
          billed: {
            usage: { inputTokens: 100, outputTokens: 10, totalTokens: 110 },
            cost: { estimatedUsd: 0.04 },
          },
        });
      }).run();
      expect(billedOf(error)?.cost.estimatedUsd).toBeCloseTo(0.09);
      expect(billedOf(error)?.usage.inputTokens).toBe(300);
    });

    it("carries the spend on a cancellation", async () => {
      const error = await failingCritic(() => {
        throw Object.assign(new Error("aborted"), { name: "AbortError" });
      }).run();
      expect((error as Error).name).toBe("AbortError");
      expect(billedOf(error)?.cost.estimatedUsd).toBeCloseTo(0.05);
    });

    it("leaves a successful critique's total unchanged", async () => {
      const { run } = failingCritic(() =>
        response({ findings: [], coverageJudgements: [] }, 0.04, 100),
      );
      const execution = (await run()) as { estimatedUsd: number };
      expect(execution.estimatedUsd).toBeCloseTo(0.09);
    });
  });

  it("carries what the earlier slices billed when the guard refuses a later call", async () => {
    const bill = (calls: number) => ({
      usage: {
        inputTokens: 100 * calls,
        outputTokens: 10 * calls,
        totalTokens: 110 * calls,
        cachedInputTokens: 5 * calls,
      },
      cost: { estimatedUsd: 0.1 * calls },
    });
    for (const [refused, billedCalls] of [
      [2, 1],
      [3, 2],
    ] as const) {
      const requests: ModelRequest<JsonObject>[] = [];
      const error = await slicedCritic(requests, (call) => call === refused)
        .execute({ ...critique(1), retrievedEvidence: many, applicationPlan: plan } as never)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(CallCostBudgetError);
      expect(requests).toHaveLength(refused);
      const billed = (error as { billed?: { cost: { estimatedUsd: number } } }).billed;
      expect(billed).toMatchObject({ usage: bill(billedCalls).usage });
      expect(billed?.cost.estimatedUsd).toBeCloseTo(bill(billedCalls).cost.estimatedUsd);
    }
    // The slices run together (#2233): when the first is refused, the second is already in
    // flight, and what it billed still reaches the error; the critique is never sent.
    const requests: ModelRequest<JsonObject>[] = [];
    const error = await slicedCritic(requests, (call) => call === 1)
      .execute({ ...critique(1), retrievedEvidence: many, applicationPlan: plan } as never)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CallCostBudgetError);
    expect(requests.map(({ outputName }) => outputName)).toEqual([
      "omission_check",
      "omission_check",
    ]);
    expect((error as { billed?: unknown }).billed).toMatchObject({ usage: bill(1).usage });
  });
});

describe("provider critic agent document language", () => {
  it("reviews the language and translation of a French CV after the cached prefix", async () => {
    const english: ModelRequest<JsonObject>[] = [];
    const french: ModelRequest<JsonObject>[] = [];
    await recordingCritic(english).execute(critique(1) as never);
    await recordingCritic(french, { ...context, language: "fr" } as ContextSnapshot).execute(
      critique(1) as never,
    );

    const [inEnglish] = english;
    const [inFrench] = french;
    expect(inFrench?.promptCache?.systemPrompt).toBe(inEnglish?.promptCache?.systemPrompt);
    expect(inFrench?.promptCache?.callInstructions).toContain("(code language)");
    expect(inFrench?.promptCache?.callInstructions).toContain("(code translation-fidelity)");
    expect(inFrench?.systemPrompt).toContain("written in French (fr)");
    expect(inEnglish?.systemPrompt).not.toContain("translation-fidelity");
    expect(inEnglish?.promptCache?.callInstructions).toBe("");
  });
});

describe("requirement-evidence grade on the critic step (#2996)", () => {
  const map = {
    mode: "semantic" as const,
    chunkCount: 2,
    entries: [
      {
        requirementId: "requirement",
        candidates: [{ chunkId: "chunk-0", score: 0.9, origin: "semantic" as const }],
      },
    ],
  };

  function gradingCritic(
    requests: ModelRequest<JsonObject>[],
    recorded: unknown[],
    failGrade = false,
  ) {
    return createProviderCriticAgent({
      context,
      promptContext: context,
      dataPolicy: () => ({}) as ModelRequest<JsonObject>["dataPolicy"],
      criticCompany: "openai",
      criticModel: "c",
      userError: (message) => new Error(message),
      evidenceGrade: {
        map: async () => map,
        eligible: async () => evidence,
        record: async (runId, graded) => {
          recorded.push({ runId, graded });
        },
      },
      createAdapter: async () => ({
        execute: async (request: ModelRequest<JsonObject>) => {
          requests.push(request);
          const grading = request.outputName === "requirement_evidence_grade";
          if (grading && failGrade) throw new Error("provider down");
          return {
            output: grading
              ? {
                  grades: [
                    {
                      requirementId: "requirement",
                      chunkId: "chunk-0",
                      grade: "supports",
                      reason: "The chunk states TypeScript tools.",
                    },
                  ],
                }
              : { findings: [], coverageJudgements: [] },
            provider: "openai",
            modelId: "c",
            usage: {
              inputTokens: grading ? 10 : 1,
              outputTokens: 1,
              totalTokens: grading ? 11 : 2,
            },
            cost: { estimatedUsd: grading ? 0.01 : 0.02 },
          } as unknown as ModelResponse<JsonObject>;
        },
      }),
    });
  }

  it("grades once on the first round, on the critic model, and bills the critique", async () => {
    const requests: ModelRequest<JsonObject>[] = [];
    const recorded: { runId: string; graded: { grading: { status: string } } }[] = [];
    const critic = gradingCritic(requests, recorded);
    const first = await critic.execute(critique(1) as never);
    await critic.execute(critique(2) as never);

    const grades = requests.filter(({ outputName }) => outputName === "requirement_evidence_grade");
    expect(grades).toHaveLength(1);
    expect(grades[0]?.model).toBe(context.modelConfiguration.critic);
    expect(grades[0]?.maxOutputTokens).toBe(criticOutputBudget(context.modelConfiguration.critic));
    expect(grades[0]?.input).toMatchObject({
      pairs: [{ requirementId: "requirement", chunkId: "chunk-0" }],
    });
    expect(first.totalTokens).toBe(13);
    expect(first.estimatedUsd).toBeCloseTo(0.03);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ runId: "run", graded: { grading: { status: "graded" } } });
  });

  it("records a failed grade and still returns the critique", async () => {
    const requests: ModelRequest<JsonObject>[] = [];
    const recorded: { graded: { grading: { status: string } } }[] = [];
    const result = await gradingCritic(requests, recorded, true).execute(critique(1) as never);
    expect(result.output).toMatchObject({ findings: [] });
    expect(result.totalTokens).toBe(2);
    expect(recorded[0]?.graded.grading.status).toBe("failed");
  });

  it("makes no grade call without the hook", async () => {
    const requests: ModelRequest<JsonObject>[] = [];
    await recordingCritic(requests).execute(critique(1) as never);
    expect(requests.map(({ outputName }) => outputName)).not.toContain(
      "requirement_evidence_grade",
    );
  });
});

describe("critic use of the requirement-evidence map (#2983)", () => {
  const v10 = {
    ...context,
    modelConfiguration: {
      ...context.modelConfiguration,
      critic: { ...context.modelConfiguration.critic, promptTemplateVersion: "cli-critic-v10" },
    },
  } as ContextSnapshot;
  // Invented evidence: chunk-0 meets the requirement in other words, chunk-1 only shares words.
  const mapped: readonly ScoredEvidenceChunk[] = [
    { ...(evidence[0] as ScoredEvidenceChunk), text: "Wrote internal developer tooling in Go." },
    { ...(evidence[1] as ScoredEvidenceChunk), text: "Attended a TypeScript tools meetup." },
  ];
  const map = {
    mode: "semantic" as const,
    chunkCount: 2,
    entries: [
      {
        requirementId: "requirement",
        candidates: [
          { chunkId: "chunk-0", score: 0.9, origin: "semantic" as const },
          { chunkId: "chunk-1", origin: "keyword" as const },
        ],
      },
    ],
  };

  function mapCritic(requests: ModelRequest<JsonObject>[], withMap: boolean, grade: boolean) {
    return createProviderCriticAgent({
      context: v10,
      promptContext: v10,
      dataPolicy: () => ({}) as ModelRequest<JsonObject>["dataPolicy"],
      criticCompany: "openai",
      criticModel: "c",
      userError: (message) => new Error(message),
      ...(withMap
        ? { mapEvidence: async () => new Map([["requirement", ["chunk-0", "chunk-1"]]]) }
        : {}),
      ...(grade
        ? {
            evidenceGrade: {
              map: async () => map,
              eligible: async () => mapped,
              record: async () => {},
            },
          }
        : {}),
      createAdapter: async () => ({
        execute: async (request: ModelRequest<JsonObject>) => {
          requests.push(request);
          const output =
            request.outputName === "requirement_evidence_grade"
              ? {
                  grades: [
                    {
                      requirementId: "requirement",
                      chunkId: "chunk-0",
                      grade: "supports",
                      reason: "States developer tooling work.",
                    },
                    {
                      requirementId: "requirement",
                      chunkId: "chunk-1",
                      grade: "does-not-support",
                      reason: "Shares words only.",
                    },
                  ],
                }
              : request.outputName === "omission_check"
                ? { omissions: [] }
                : { findings: [], coverageJudgements: [] };
          return {
            output,
            provider: "openai",
            modelId: "c",
            usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
            cost: { estimatedUsd: 0 },
          } as unknown as ModelResponse<JsonObject>;
        },
      }),
    });
  }

  const themesOf = (requests: ModelRequest<JsonObject>[]) =>
    Object.fromEntries(
      requests
        .filter(({ outputName }) => outputName === "omission_check")
        .flatMap(({ input }) => input.chunks as { id: string; themeIds: string[] }[])
        .map(({ id, themeIds }) => [id, themeIds]),
    );

  it("cites the map's chunks for the check and drops the pairs the grade rejected", async () => {
    const requests: ModelRequest<JsonObject>[] = [];
    const critic = mapCritic(requests, true, true);
    await critic.execute({ ...critique(1), retrievedEvidence: mapped } as never);
    expect(themesOf(requests)).toEqual({ "chunk-0": ["requirement"], "chunk-1": [] });
    const graded = requests.findIndex(
      ({ outputName }) => outputName === "requirement_evidence_grade",
    );
    const checked = requests.findIndex(({ outputName }) => outputName === "omission_check");
    expect(graded).toBeLessThan(checked);

    // A later round keeps the first round's grade.
    requests.length = 0;
    await critic.execute({ ...critique(2), retrievedEvidence: mapped } as never);
    expect(themesOf(requests)).toEqual({ "chunk-0": ["requirement"], "chunk-1": [] });
  });

  it("lets the map choose the critic's plan chunk and leaves words alone without it", async () => {
    const withMap: ModelRequest<JsonObject>[] = [];
    await mapCritic(withMap, true, false).execute({
      ...critique(1),
      retrievedEvidence: mapped,
    } as never);
    const plain: ModelRequest<JsonObject>[] = [];
    await mapCritic(plain, false, false).execute({
      ...critique(1),
      retrievedEvidence: mapped,
    } as never);
    const plan = (requests: ModelRequest<JsonObject>[]) =>
      JSON.stringify(
        requests.find(({ outputName }) => outputName === "draft_critique")?.input.achievementPlan,
      );
    expect(plan(withMap)).toContain("chunk-0");
    expect(plan(plain)).not.toContain("chunk-0");
    expect(themesOf(plain)["chunk-0"]).toEqual([]);
    // Ungraded, the keyword candidate is cited too; the grade is what drops it.
    expect(themesOf(withMap)).toEqual({ "chunk-0": ["requirement"], "chunk-1": ["requirement"] });
  });
});
