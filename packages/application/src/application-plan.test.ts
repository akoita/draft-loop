import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { JsonObject, ModelRequest, ModelResponse } from "@draft-loop/providers";
import type { ApplicationPlan, ApplicationPlanReview } from "@draft-loop/schemas/application-plan";
import { describe, expect, it } from "vitest";

import { createProviderApplicationPlanner } from "./application-plan-agent.js";
import { createAuthorAdjudicationPrompt } from "./author-adjudication.js";
import { criticSystemPrompt } from "./critic-adjudication.js";
import { withApplicationPlan } from "./critic-application-plan.js";
import { criticCoverageJudgementParts } from "./critic-critique-contract.js";
import {
  emphasisPlanThemeSourceInstructions,
  emphasisThemeSourceInstructions,
} from "./critic-emphasis.js";
import type { RunCvSelectionHook } from "./run-cv-selection.js";

const chunkId = "c".repeat(64);
const otherChunkId = "d".repeat(64);
const evidence = [chunkId, otherChunkId].map(
  (id, ordinal): ScoredEvidenceChunk => ({
    id,
    workspaceId: "workspace-1",
    sourceId: "source-1",
    ordinal,
    lineStart: 1,
    lineEnd: 2,
    checksum: "a".repeat(64),
    text: `Evidence ${ordinal}`,
    rank: ordinal,
  }),
);

const theme = (title: string, ids: string[], gap = false) => ({
  title,
  rationale: "The job centres on it.",
  requirementIds: ["requirement-1"],
  evidenceChunkIds: ids,
  gap,
});
const plan: ApplicationPlan = {
  themes: [
    theme("Tokenisation", [chunkId]),
    theme("Payments", [otherChunkId]),
    theme("Kubernetes", [], true),
  ],
  leads: {
    summaryAngle: "Lead with tokenisation delivery.",
    coreAreas: [
      { text: "Tokenisation", themeRank: 1 },
      { text: "Payments", themeRank: 2 },
      { text: "Platform", themeRank: 1 },
    ],
  },
  cuts: [{ action: "compress", target: "Certification list", reason: "The job ignores it." }],
};

describe("author prompt with a plan", () => {
  it("states and sends the plan on the first draft", () => {
    const prompt = createAuthorAdjudicationPrompt({ applicationPlan: plan });
    expect(prompt.providerInput.applicationPlan).toEqual(plan);
    expect(createAuthorAdjudicationPrompt().providerInput).not.toHaveProperty("applicationPlan");
  });
});

describe("critic theme source", () => {
  const parts = () =>
    criticCoverageJudgementParts(undefined, { requirements: [] }, { sections: [] });

  it("uses the plan's themes in the emphasis review", () => {
    const withPlan = withApplicationPlan(parts(), plan);
    const prompt = withPlan.systemPrompt(criticSystemPrompt);
    expect(prompt).toContain(emphasisPlanThemeSourceInstructions);
    expect(prompt).not.toContain(emphasisThemeSourceInstructions);
    expect(withPlan.input.applicationPlan).toEqual(plan);
  });

  it("derives themes from context without a plan", () => {
    const without = withApplicationPlan(parts(), undefined);
    expect(without.systemPrompt(criticSystemPrompt)).toContain(emphasisThemeSourceInstructions);
    expect(without.input).not.toHaveProperty("applicationPlan");
  });
});

function plannerWith(
  responses: JsonObject[],
  authorProfile?: unknown,
  cvSelection?: RunCvSelectionHook,
) {
  const requests: ModelRequest<JsonObject>[] = [];
  const context = {
    id: "context-1",
    requirements: [{ id: "requirement-1", text: "x", priority: "critical" }],
    modelConfiguration: {
      author: {
        company: "anthropic",
        modelId: "a",
        role: "author",
        promptTemplateVersion: "cli-author-v11",
        ...(authorProfile === undefined ? {} : { profile: authorProfile }),
      },
      critic: {
        company: "openai",
        modelId: "c",
        role: "critic",
        promptTemplateVersion: "cli-critic-v5",
      },
    },
  } as unknown as ContextSnapshot;
  const planner = createProviderApplicationPlanner({
    promptContext: context,
    dataPolicy: () => ({}) as ModelRequest<JsonObject>["dataPolicy"],
    createAdapter: async (company) => ({
      execute: async (request) => {
        requests.push(request);
        return {
          provider: company,
          modelId: "m",
          providerRequestId: "req-1",
          structuredOutputSha256: "b".repeat(64),
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
          cost: { estimatedUsd: 0.01 },
          output: responses.shift() ?? {},
        } as unknown as ModelResponse<JsonObject>;
      },
    }),
    author: { company: "anthropic", modelId: "a" },
    critic: { company: "openai", modelId: "c" },
    userError: (message) => new Error(message),
    ...(cvSelection === undefined ? {} : { cvSelection }),
  });
  return { planner, requests, context };
}

describe("provider application planner", () => {
  const request = (context: ContextSnapshot) => ({
    executionId: "run-1:plan:plan",
    runId: "run-1",
    context,
    retrievedEvidence: evidence,
  });
  const aliased = (value: ApplicationPlan): JsonObject =>
    JSON.parse(
      JSON.stringify(value).replaceAll(chunkId, "E1").replaceAll(otherChunkId, "E2"),
    ) as JsonObject;

  it("sends evidence under aliases and maps the plan back to real ids", async () => {
    const { planner, requests, context } = plannerWith([aliased(plan)]);
    const execution = await planner.plan(request(context));
    expect(execution.output).toEqual(plan);
    expect(JSON.stringify(requests[0]?.input)).not.toContain(chunkId);
    expect(JSON.stringify(requests[0]?.outputSchema)).toContain('"enum":["E1","E2"]');
    expect(requests[0]?.model.role).toBe("author");
  });

  it("rejects a plan that cites an evidence or requirement id the request lacks", async () => {
    const unknownEvidence = aliased(plan);
    (unknownEvidence.themes as JsonObject[])[0] = {
      ...theme("Tokenisation", ["ghost"]),
    } as JsonObject;
    const { planner, context } = plannerWith([unknownEvidence]);
    await expect(planner.plan(request(context))).rejects.toMatchObject({
      code: "invalid-response",
    });
    const unknownRequirement = aliased({
      ...plan,
      themes: [{ ...plan.themes[0], requirementIds: ["nope"] }, plan.themes[1], plan.themes[2]],
    } as ApplicationPlan);
    const second = plannerWith([unknownRequirement]);
    await expect(second.planner.plan(request(second.context))).rejects.toMatchObject({
      code: "invalid-response",
    });
  });

  it("keeps the five most important themes of a longer plan, and their core areas", async () => {
    const extra = [1, 2, 3].map((n) => theme(`Extra ${n}`, [otherChunkId]));
    const long = aliased({
      ...plan,
      themes: [...plan.themes, ...extra],
      leads: {
        ...plan.leads,
        coreAreas: [...plan.leads.coreAreas, { text: "Extra", themeRank: 6 }],
      },
    } as ApplicationPlan);
    const { planner, context } = plannerWith([long]);
    const execution = await planner.plan(request(context));
    expect(execution.output.themes.map(({ title }) => title)).toEqual([
      ...plan.themes.map(({ title }) => title),
      "Extra 1",
      "Extra 2",
    ]);
    expect(execution.output.leads.coreAreas).toEqual(plan.leads.coreAreas);
  });

  it("makes a theme's gap flag agree with its evidence, reading the plan's leads", async () => {
    const mixed = aliased({
      ...plan,
      themes: [
        plan.themes[0],
        theme("Payments", [otherChunkId], true),
        theme("Kubernetes", [], false),
        theme("Hiring", [chunkId], true),
      ],
    } as ApplicationPlan);
    const { planner, context } = plannerWith([mixed]);
    const execution = await planner.plan(request(context));
    expect(execution.output.themes.slice(1)).toEqual([
      theme("Payments", [otherChunkId], false),
      theme("Kubernetes", [], true),
      theme("Hiring", [], true),
    ]);
    expect(execution.output.leads).toEqual(plan.leads);
  });

  it("caps the plan at its own budget, or at the selected profile's budget", async () => {
    const legacy = plannerWith([aliased(plan)]);
    await legacy.planner.plan(request(legacy.context));
    // Room for a writer that thinks before it answers: 4,096 stopped one call in five (#3390).
    expect(legacy.requests[0]?.maxOutputTokens).toBe(16_384);

    // Profile-aware adapters reject a request budget that differs from the profile's.
    const profiled = plannerWith([aliased(plan)], { runtime: { maxOutputTokens: 32_768 } });
    await profiled.planner.plan(request(profiled.context));
    expect(profiled.requests[0]?.maxOutputTokens).toBe(32_768);
  });

  it("selects before the plan on the critic model and bills it on the review (#3543)", async () => {
    const order: string[] = [];
    const cvSelection: RunCvSelectionHook = {
      restore: async () => "none",
      forAuthor: () => undefined,
      mustInclude: () => undefined,
      kept: () => undefined,
      ledgerEntries: () => undefined,
      select: async (runId, call) => {
        order.push(`select:${runId}`);
        await call({ systemPrompt: "s", input: {}, outputSchema: {}, outputName: "grade" });
        return {
          usage: { inputTokens: 100, outputTokens: 10, totalTokens: 110 },
          cost: { estimatedUsd: 0.5 },
        };
      },
    };
    const { planner, requests, context } = plannerWith(
      [{}, aliased(plan), { verdict: "accept", points: [] }],
      undefined,
      cvSelection,
    );
    const planned = await planner.plan(request(context));
    expect(order).toEqual(["select:run-1"]);
    expect(requests.map(({ model }) => model.role)).toEqual(["critic", "author"]);
    expect(planned.totalTokens).toBe(2);
    const reviewed = await planner.review({ ...request(context), plan });
    expect(reviewed.totalTokens).toBe(112);
    expect(reviewed.estimatedUsd).toBeCloseTo(0.51);
  });

  it("has the critic model review the plan", async () => {
    const { planner, requests, context } = plannerWith([{ verdict: "accept", points: [] }]);
    const execution = await planner.review({ ...request(context), plan });
    expect(execution.output.verdict).toBe("accept");
    expect(requests[0]?.model.role).toBe("critic");
    expect(JSON.stringify(requests[0]?.input)).toContain("applicationPlan");
  });

  it("brings a long or over-full critic review within the schema's limits (#1983)", async () => {
    const long = `${"Lead with the platform migration and its measured outcome ".repeat(6)}end`;
    const points = [
      { text: long, themeRank: 1 },
      { text: "Rank two is a gap.", themeRank: 9 },
      { text: "   ", themeRank: null },
      ...Array.from({ length: 5 }, (_, index) => ({ text: `Point ${index}`, themeRank: null })),
    ];
    const { planner, context } = plannerWith([{ verdict: "revise", points }]);
    const execution = await planner.review({ ...request(context), plan });
    const reviewed = execution.output.points;
    expect(reviewed).toHaveLength(5);
    expect(reviewed[0]?.text.length).toBeLessThanOrEqual(240);
    expect(reviewed[0]?.text.endsWith("…")).toBe(true);
    expect(reviewed[1]).toEqual({ text: "Rank two is a gap.", themeRank: null });
    expect(reviewed.some(({ text }) => text.trim() === "")).toBe(false);
  });

  it("names the schema issue when a review still fails, without its text", async () => {
    const { planner, context } = plannerWith([{ verdict: "revise", points: [] }]);
    const rejected = await planner
      .review({ ...request(context), plan })
      .catch((error: unknown) => error);
    expect(rejected).toMatchObject({
      code: "invalid-response",
      diagnostics: [{ code: "custom", path: "points" }],
    });
  });

  it("names the failed checks when a first plan is rejected, without its text", async () => {
    const tooFewThemes = aliased({ ...plan, themes: plan.themes.slice(0, 1) } as ApplicationPlan);
    const { planner, context } = plannerWith([tooFewThemes]);
    const rejected = await planner.plan(request(context)).catch((error: unknown) => error);
    expect(rejected).toMatchObject({
      code: "invalid-response",
      diagnostics: expect.arrayContaining([expect.objectContaining({ path: "themes" })]),
    });
    expect(JSON.stringify(rejected)).not.toContain("Tokenisation");
  });

  it("keeps the reviewed plan when a revision breaks the plan's checks, naming them", async () => {
    const review: ApplicationPlanReview = {
      verdict: "revise",
      points: [{ text: "Lead with the gap.", themeRank: 2 }],
    };
    const tooFewThemes = aliased({ ...plan, themes: plan.themes.slice(0, 1) } as ApplicationPlan);
    const { planner, context } = plannerWith([tooFewThemes]);

    const execution = await planner.revise({ ...request(context), plan, review });

    expect(execution.output).toEqual(plan);
    expect(execution.estimatedUsd).not.toBeNull();
    expect(execution.rejectedDiagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "themes" })]),
    );
  });

  it("takes a valid revision as returned, with no rejected checks", async () => {
    const review: ApplicationPlanReview = {
      verdict: "revise",
      points: [{ text: "Tighten.", themeRank: null }],
    };
    const { planner, context } = plannerWith([aliased(plan)]);

    const execution = await planner.revise({ ...request(context), plan, review });

    expect(execution.output).toEqual(plan);
    expect(execution).not.toHaveProperty("rejectedDiagnostics");
  });
});
