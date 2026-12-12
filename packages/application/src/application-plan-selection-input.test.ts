import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { JsonObject, ModelRequest, ModelResponse } from "@draft-loop/providers";
import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { describe, expect, it } from "vitest";

import { createProviderApplicationPlanner } from "./application-plan-agent.js";
import {
  maximumPlanSelectionFactLength,
  type PlanSelectionSource,
  planCvSelection,
  planSelectionInstructions,
} from "./application-plan-selection-input.js";
import type { RunCvSelectionHook } from "./run-cv-selection.js";

// Fictional requirements, accomplishments and evidence only (#3792).
const chunkIds = ["c".repeat(64), "d".repeat(64), "e".repeat(64)];
const texts = [
  "Northwind 2019-2023. Automated monthly invoice checks for the billing team with spreadsheet macros.",
  "Northwind 2019-2023. Rebuilt the invoice export service so month-end closing took one day.",
  "Fabrikam 2015-2018. Trained seasonal staff on the stock system.",
];
const evidence = chunkIds.map(
  (id, ordinal): ScoredEvidenceChunk => ({
    id,
    workspaceId: "workspace-1",
    sourceId: "source-1",
    ordinal,
    lineStart: 1,
    lineEnd: 2,
    checksum: "a".repeat(64),
    text: texts[ordinal] ?? "",
    rank: ordinal,
  }),
);

function entry(id: string, subjectId: string, value: string, excerpt?: string) {
  return {
    id,
    subjectId,
    action:
      excerpt === undefined
        ? { basis: "inferred", value, readsFrom: { entryIds: [], factIds: ["f"] } }
        : { basis: "quoted", value, excerpt, source: {} },
  } as unknown as AccomplishmentLedgerEntry;
}

const entries = [
  entry(
    "checks",
    "northwind",
    "Automated monthly invoice checks",
    "Automated monthly invoice checks for the billing team",
  ),
  entry(
    "export",
    "northwind",
    "Rebuilt the invoice export service",
    "Rebuilt the invoice export service so month-end closing took one day",
  ),
  // No retrieved chunk states it: the writer could not cite it.
  entry(
    "audit",
    "northwind",
    "Led the yearly invoice audit",
    "Led the yearly invoice audit with the finance team",
  ),
  entry(
    "staff",
    "fabrikam",
    "Trained seasonal staff",
    "Trained seasonal staff on the stock system",
  ),
];
const answer = (requirementId: string, support: "supports" | "partly-supports" = "supports") => ({
  requirementId,
  support,
});
const source: PlanSelectionSource = {
  selection: {
    roles: [
      { subjectId: "northwind", role: "Operations analyst", employer: "Northwind", undated: false },
      { subjectId: "fabrikam", role: "Store manager", employer: "Fabrikam", undated: false },
    ],
    items: [
      {
        entryId: "export",
        subjectId: "northwind",
        tier: "should-include",
        answers: [answer("r-invoices")],
        reason: "Supports invoices.",
      },
      {
        entryId: "checks",
        subjectId: "northwind",
        tier: "must-include",
        answers: [answer("r-invoices")],
        reason: "Supports invoices.",
      },
      {
        entryId: "audit",
        subjectId: "northwind",
        tier: "must-include",
        answers: [answer("r-invoices"), answer("r-audit")],
        reason: "Supports audit.",
      },
      { entryId: "staff", subjectId: "fabrikam", tier: "cut", answers: [], reason: "Not asked." },
    ],
    unansweredRequirementIds: ["r-kubernetes"],
  },
  entries,
};
const requirements = [{ id: "r-invoices" }, { id: "r-audit" }, { id: "r-kubernetes" }] as never;

describe("planCvSelection", () => {
  const view = planCvSelection(source, evidence, requirements);

  it("names the preferred example, its alternative and the unresolved gaps", () => {
    expect(view?.requirements).toEqual([
      {
        requirementId: "r-invoices",
        preferred: {
          entryId: "checks",
          role: "Operations analyst, Northwind",
          tier: "must-include",
          support: "supports",
          fact: "Automated monthly invoice checks",
          evidenceChunkIds: [chunkIds[0]],
        },
        alternatives: [
          {
            entryId: "export",
            role: "Operations analyst, Northwind",
            tier: "should-include",
            support: "supports",
            fact: "Rebuilt the invoice export service",
            evidenceChunkIds: [chunkIds[1]],
          },
        ],
      },
    ]);
    // The audit entry answers r-audit but no retrieved chunk states it: a gap, not an example.
    expect(view?.gaps).toEqual(["r-audit", "r-kubernetes"]);
  });

  it("lists what the selection cut on purpose, with its role", () => {
    expect(view?.cuts).toEqual([
      { entryId: "staff", role: "Store manager, Fabrikam", fact: "Trained seasonal staff" },
    ]);
  });

  it("sends short facts and evidence ids only, never an excerpt", () => {
    const sent = JSON.stringify(view);
    expect(sent).not.toContain("for the billing team");
    expect(sent).not.toContain("month-end");
    const long = planCvSelection(
      {
        ...source,
        entries: [entry("checks", "northwind", "x".repeat(400), entries[0]?.action.value)],
      },
      evidence,
      requirements,
    );
    expect(JSON.stringify(long).length).toBeLessThan(2_000);
    expect(maximumPlanSelectionFactLength).toBe(160);
  });

  it("is the same whatever the ledger's order, and nothing without a selection", () => {
    expect(
      planCvSelection({ ...source, entries: [...entries].reverse() }, evidence, requirements),
    ).toEqual(view);
    expect(
      planCvSelection({ selection: { ...source.selection, items: [] }, entries }, evidence, []),
    ).toBeUndefined();
  });
});

describe("the plan request (#3792)", () => {
  const plan = {
    themes: [
      {
        title: "Invoices",
        rationale: "The job centres on it.",
        requirementIds: ["r-invoices"],
        evidenceChunkIds: ["E1"],
        gap: false,
      },
      {
        title: "Closing",
        rationale: "The job names it.",
        requirementIds: ["r-invoices"],
        evidenceChunkIds: ["E2"],
        gap: false,
      },
      {
        title: "Kubernetes",
        rationale: "The job asks for it.",
        requirementIds: ["r-kubernetes"],
        evidenceChunkIds: [],
        gap: true,
      },
    ],
    leads: {
      summaryAngle: "Lead with invoice automation.",
      coreAreas: [
        { text: "Invoices", themeRank: 1 },
        { text: "Closing", themeRank: 2 },
        { text: "Automation", themeRank: 1 },
      ],
    },
    cuts: [{ action: "compress", target: "Certification list", reason: "The job ignores it." }],
  } as unknown as JsonObject;

  function context(version: string) {
    return {
      id: "context-1",
      requirements: [
        { id: "r-invoices", text: "Invoices", priority: "critical" },
        { id: "r-audit", text: "Audit", priority: "high" },
        { id: "r-kubernetes", text: "Kubernetes", priority: "high" },
      ],
      modelConfiguration: {
        author: {
          company: "anthropic",
          modelId: "a",
          role: "author",
          promptTemplateVersion: version,
        },
        critic: {
          company: "openai",
          modelId: "c",
          role: "critic",
          promptTemplateVersion: "cli-critic-v13",
        },
      },
    } as unknown as ContextSnapshot;
  }

  const hook = (forPlan: boolean): RunCvSelectionHook => ({
    restore: async () => "none",
    forAuthor: () => undefined,
    mustInclude: () => undefined,
    kept: () => undefined,
    ledgerEntries: () => undefined,
    select: async () => undefined,
    ...(forPlan ? { forPlan: () => source } : {}),
  });

  async function planRequest(version: string, cvSelection?: RunCvSelectionHook) {
    const requests: ModelRequest<JsonObject>[] = [];
    const planner = createProviderApplicationPlanner({
      promptContext: context(version),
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
            output: plan,
          } as unknown as ModelResponse<JsonObject>;
        },
      }),
      author: { company: "anthropic", modelId: "a" },
      critic: { company: "openai", modelId: "c" },
      userError: (message) => new Error(message),
      ...(cvSelection === undefined ? {} : { cvSelection }),
    });
    await planner.plan({
      executionId: "run-1:plan:plan",
      runId: "run-1",
      context: context(version),
      retrievedEvidence: evidence,
    });
    const sent = requests.find(({ outputName }) => outputName === "application_plan");
    if (sent === undefined) throw new Error("No plan request was captured.");
    return sent;
  }

  it("sends the plan view under evidence aliases, with its instructions, on v28", async () => {
    const sent = await planRequest("cli-author-v28", hook(true));
    const input = sent.input as { selectionPlan?: { requirements: { preferred: unknown }[] } };
    expect(sent.systemPrompt).toContain(planSelectionInstructions);
    expect(input.selectionPlan?.requirements[0]?.preferred).toMatchObject({
      entryId: "checks",
      evidenceChunkIds: ["E1"],
    });
    expect(JSON.stringify(input.selectionPlan)).not.toContain(chunkIds[0]);
    expect(sent.model).toMatchObject({ company: "anthropic", modelId: "a" });
  });

  it("keeps the old request on an earlier version and for a run without a selection", async () => {
    const earlier = await planRequest("cli-author-v27", hook(true));
    const without = await planRequest("cli-author-v28", hook(false));
    const none = await planRequest("cli-author-v28");
    for (const sent of [earlier, without, none]) {
      expect(sent.systemPrompt).not.toContain(planSelectionInstructions);
      expect((sent.input as JsonObject).selectionPlan).toBeUndefined();
    }
    expect(without.systemPrompt).toBe(none.systemPrompt);
    expect(without.input).toEqual(none.input);
  });
});
