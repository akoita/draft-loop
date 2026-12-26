import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import { CallCostBudgetError } from "@draft-loop/orchestrator";
import type { JsonObject, ModelRequest, ModelResponse } from "@draft-loop/providers";
import type { ApplicationPlan } from "@draft-loop/schemas/application-plan";
import { describe, expect, it } from "vitest";

import { createProviderApplicationPlanner } from "./application-plan-agent.js";
import { worstCallCostUsd } from "./call-cost-guard.js";
import type { RunCostForecast } from "./run-cost-forecast.js";
import type { CvSelectionBill, RunCvSelectionHook } from "./run-cv-selection.js";

// Fictional requirement, evidence and plan only (#3787).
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
    theme("Billing", [chunkId]),
    theme("Payments", [otherChunkId]),
    theme("Kubernetes", [], true),
  ],
  leads: {
    summaryAngle: "Lead with billing delivery.",
    coreAreas: [
      { text: "Billing", themeRank: 1 },
      { text: "Payments", themeRank: 2 },
      { text: "Platform", themeRank: 1 },
    ],
  },
  cuts: [{ action: "compress", target: "Certification list", reason: "The job ignores it." }],
};
const aliasedPlan = JSON.parse(
  JSON.stringify(plan).replaceAll(chunkId, "E1").replaceAll(otherChunkId, "E2"),
) as JsonObject;
const accept: JsonObject = { verdict: "accept", points: [] };

const context = {
  id: "context-1",
  requirements: [{ id: "requirement-1", text: "Billing", priority: "critical" }],
  modelConfiguration: {
    // A priced author model, so the plan call has a worst cost to check.
    author: {
      company: "anthropic",
      modelId: "claude-haiku-5-5",
      role: "author",
      promptTemplateVersion: "cli-author-v11",
    },
    critic: {
      company: "openai",
      modelId: "c",
      role: "critic",
      promptTemplateVersion: "cli-critic-v5",
    },
  },
} as unknown as ContextSnapshot;

function selectionHook(bill: CvSelectionBill | undefined): RunCvSelectionHook {
  let selected = false;
  return {
    restore: async () => "none",
    forAuthor: () => undefined,
    mustInclude: () => undefined,
    kept: () => undefined,
    ledgerEntries: () => undefined,
    select: async () => {
      // Like the real hook, a run selects (and bills) once.
      if (selected) return undefined;
      selected = true;
      return bill;
    },
  };
}

function plannerWith(
  responses: JsonObject[],
  bill?: CvSelectionBill,
  recordCostForecast?: (forecast: RunCostForecast) => void,
) {
  const requests: ModelRequest<JsonObject>[] = [];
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
    author: { company: "anthropic", modelId: "claude-haiku-5-5" },
    critic: { company: "openai", modelId: "c" },
    userError: (message) => new Error(message),
    ...(bill === undefined ? {} : { cvSelection: selectionHook(bill) }),
    recordCostForecast,
  });
  return { planner, requests };
}

/** The context with a critic the catalog prices. */
const priced = {
  ...context,
  modelConfiguration: {
    ...context.modelConfiguration,
    critic: { ...context.modelConfiguration.critic, modelId: "gpt-6.1-terra" },
  },
} as unknown as ContextSnapshot;

const request = (remainingCostUsd?: number) => ({
  executionId: "run-1:plan:plan",
  runId: "run-1",
  context,
  retrievedEvidence: evidence,
  ...(remainingCostUsd === undefined ? {} : { remainingCostUsd }),
});
const grading = (estimatedUsd: number | null): CvSelectionBill => ({
  usage: { inputTokens: 100, outputTokens: 10, totalTokens: 110 },
  cost: { estimatedUsd },
});

/** The plan call's worst cost, measured on a planner without a selection. */
async function planWorstCost(): Promise<number> {
  const { planner, requests } = plannerWith([aliasedPlan]);
  await planner.plan(request());
  const worst = requests[0] === undefined ? undefined : worstCallCostUsd(requests[0]);
  if (worst === undefined) throw new Error("The author model has a catalog price.");
  return worst;
}

describe("selection spend in the plan step (#3787)", () => {
  it("refuses a plan the selection's spend no longer leaves room for, and keeps that spend", async () => {
    const worst = await planWorstCost();
    // The run could afford the plan alone, but not after the grading call it already paid.
    const { planner, requests } = plannerWith([accept], grading(0.3));
    const refused = await planner.plan(request(worst + 0.2)).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(CallCostBudgetError);
    expect(requests).toHaveLength(0);
    expect((refused as { billed?: CvSelectionBill }).billed?.cost.estimatedUsd).toBeCloseTo(0.3);
    // The failure carried the bill, so a later review does not add it a second time.
    const reviewed = await planner.review({ ...request(), plan });
    expect(reviewed.estimatedUsd).toBeCloseTo(0.01);
  });

  it("bills the selection once, on the review, when planning succeeds", async () => {
    const worst = await planWorstCost();
    const { planner } = plannerWith([aliasedPlan, accept, accept], grading(0.3));
    const planned = await planner.plan(request(worst + 0.5));
    expect(planned.estimatedUsd).toBeCloseTo(0.01);
    expect((await planner.review({ ...request(1), plan })).estimatedUsd).toBeCloseTo(0.31);
    expect((await planner.review({ ...request(1), plan })).estimatedUsd).toBeCloseTo(0.01);
  });

  it("carries the selection's bill on a failed review and not on its retry", async () => {
    const { planner } = plannerWith([aliasedPlan, { verdict: "revise", points: [] }, accept], {
      ...grading(0.3),
    });
    await planner.plan(request());
    const failed = await planner.review({ ...request(), plan }).catch((error: unknown) => error);
    expect((failed as { billed?: CvSelectionBill }).billed?.cost.estimatedUsd).toBeCloseTo(0.31);
    expect((await planner.review({ ...request(), plan })).estimatedUsd).toBeCloseTo(0.01);
  });

  it("carries the selection's bill on an invalid plan", async () => {
    const { planner } = plannerWith([{ themes: "not a plan" }], grading(0.3));
    const failed = await planner.plan(request()).catch((error: unknown) => error);
    expect((failed as { billed?: CvSelectionBill }).billed?.cost.estimatedUsd).toBeCloseTo(0.31);
  });

  it("keeps an unknown price unknown instead of reading it as free", async () => {
    const worst = await planWorstCost();
    const { planner } = plannerWith([aliasedPlan, accept], grading(null));
    await planner.plan(request(worst + 0.01));
    expect((await planner.review({ ...request(), plan })).estimatedUsd).toBeNull();
  });

  it("changes nothing for a run without a selection", async () => {
    const { planner } = plannerWith([aliasedPlan, accept]);
    expect((await planner.plan(request(5))).estimatedUsd).toBeCloseTo(0.01);
    expect((await planner.review({ ...request(5), plan })).estimatedUsd).toBeCloseTo(0.01);
  });
});

describe("a limit that cannot reach a first draft (#4121)", () => {
  it("stops before the selection or any plan call is paid", async () => {
    const { planner, requests } = plannerWith([aliasedPlan], grading(0.01));
    await expect(planner.plan({ ...request(0.0001), context: priced })).rejects.toThrow(
      /a plan and a first draft could cost/u,
    );

    expect(requests).toEqual([]);
  });
});

describe("the cost forecast of the plan step (#4138)", () => {
  it("is recorded once before the first paid call, with or without a limit", async () => {
    for (const limit of [undefined, 5]) {
      const forecasts: RunCostForecast[] = [];
      const callsBefore: number[] = [];
      const { planner, requests } = plannerWith([aliasedPlan], undefined, (forecast) => {
        forecasts.push(forecast);
        callsBefore.push(requests.length);
      });
      await planner.plan({ ...request(limit), context: priced });
      expect(forecasts).toHaveLength(1);
      expect(forecasts[0]?.firstDraftUsd).toBeGreaterThan(0);
      expect(callsBefore).toEqual([0]);
    }
  });

  it("is left out when a model has no catalog price", async () => {
    const forecasts: RunCostForecast[] = [];
    const { planner } = plannerWith([aliasedPlan], undefined, (made) => forecasts.push(made));
    await planner.plan(request(5));
    expect(forecasts).toEqual([]);
  });
});
