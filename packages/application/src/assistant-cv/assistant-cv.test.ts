import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AuthorAgent, AuthorRequest } from "@draft-loop/orchestrator";
import type { JsonObject, ModelRequest, ModelResponse } from "@draft-loop/providers";
import { type AssistantCv, assistantCvSchema } from "@draft-loop/schemas/assistant-cv";
import { describe, expect, it } from "vitest";

import { createRecordedAuthorAgent } from "../run-author-input.js";
import { checkAssistantCv, withRunPassageIds } from "./cv-draft-check.js";
import type { CvWritingMaterial } from "./cv-material.js";
import { cvMaterialPage } from "./cv-material-pages.js";
import { assistantCvEnabled, assistantCvSetting } from "./setting.js";
import { readSubmittedCv, recordSubmittedCv, submittedCvBudget } from "./submitted-cv.js";

// An invented career.
const passage = (id: string, text: string, ordinal: number): ScoredEvidenceChunk => ({
  id,
  workspaceId: "workspace",
  sourceId: ordinal < 3 ? "career" : "notes",
  ordinal,
  lineStart: ordinal + 1,
  lineEnd: ordinal + 1,
  checksum: "b".repeat(64),
  text,
  rank: ordinal,
});
const evidence = [
  passage("name", "Ada Example, ada@example.com", 0),
  passage("migration", "Led the billing migration at Northwind, March 2021, team of four.", 1),
  passage("pricing", "Wrote the pricing service in Kotlin, piloted by two analysts.", 2),
  passage("talk", "Gave a talk on invoices to 40 people.", 3),
];
const context = {
  id: "context",
  workspaceId: "workspace",
  language: "en",
  jobDescription: "Role: Kotlin engineer",
  candidateInstructions: "Keep it short.",
  evidenceManifest: ["career", "notes"].map((id) => ({
    id,
    path: `/private/${id}.md`,
    checksum: "a".repeat(64),
  })),
  requirements: [{ id: "requirement", text: "Kotlin", priority: "high" }],
  outputConstraints: { format: "pdf", requiredSections: [] },
  modelConfiguration: {
    author: { company: "anthropic", modelId: "writer", promptTemplateVersion: "cli-author-v28" },
    critic: { company: "openai", modelId: "reader", promptTemplateVersion: "cli-critic-v12" },
  },
} as unknown as ContextSnapshot;
const material: CvWritingMaterial = { id: `cvm_${"0".repeat(32)}`, context, evidence };

const cv = (...lines: readonly (readonly [string, readonly string[]])[]): AssistantCv => ({
  sections: [
    {
      title: "Header",
      kind: "header",
      lines: [{ type: "paragraph", text: "Ada Example, ada@example.com", sources: ["E1"] }],
    },
    {
      title: "Experience",
      kind: "experience",
      lines: lines.map(([text, sources]) => ({ type: "bullet", text, sources: [...sources] })),
    },
  ],
});
const migration = ["Led the billing migration at Northwind in March 2021.", ["E2"]] as const;

describe("the setting", () => {
  it("is off unless asked for", () => {
    expect(assistantCvEnabled({})).toBe(false);
    expect(assistantCvEnabled({ [assistantCvSetting]: " On " })).toBe(true);
  });
});

describe("the material", () => {
  it("gives the brief and the job once, and every passage once in its order", () => {
    const first = cvMaterialPage(material, 1, 150);
    const pages = Array.from({ length: first?.pages ?? 0 }, (_, index) =>
      cvMaterialPage(material, index + 1, 150),
    );

    expect(pages.length).toBeGreaterThan(1);
    expect(first?.job).toMatchObject({ candidate_instructions: "Keep it short.", language: "en" });
    expect(first?.brief).toContain("WHAT IS TRUE");
    expect(first?.brief).not.toContain("achievementPlan");
    expect(pages[1]?.brief).toBeUndefined();
    const passages = pages.flatMap((page) =>
      (page?.passages ?? []).flatMap((group) => Object.entries(group.passages)),
    );
    expect(passages).toEqual(evidence.map(({ text }, index) => [`E${index + 1}`, text]));
    expect(cvMaterialPage(material, pages.length + 1, 150)).toBeUndefined();
  });

  it("names no local path or internal id", () => {
    const page = JSON.stringify(cvMaterialPage(material, 1));
    expect(page).not.toContain("/private/");
    expect(page).not.toContain('"migration"');
  });
});

describe("the check", () => {
  it("accepts true lines and says nothing about a model", () => {
    const answer = checkAssistantCv(material, cv(migration));
    expect(answer).toMatchObject({ accepted: true, refused: [], questions: [] });
  });

  it("refuses a figure nobody stated and a line without a source, with the reason", () => {
    const answer = checkAssistantCv(
      material,
      cv(migration, ["Led a team of 90.", ["E2"]], ["Wrote services.", []]),
    );
    expect(answer.accepted).toBe(false);
    expect(answer.refused.map(({ line }) => line)).toEqual(["L3", "L4"]);
    expect(answer.refused[0]?.reasons).toEqual(['"90" is nowhere in the evidence.']);
  });

  it("asks about a figure another passage holds", () => {
    const answer = checkAssistantCv(material, cv(["Spoke to 40 people on invoices.", ["E2"]]));
    expect(answer).toMatchObject({ accepted: true, questions: [{ line: "L2" }] });
  });

  it("refuses a CV above the line limit", () => {
    const lines = Array.from({ length: 200 }, () => migration);
    expect(assistantCvSchema.safeParse(cv(...lines)).success).toBe(false);
  });
});

function history() {
  const events: { eventType: string; entityId: string; payload: unknown }[] = [];
  const storage = {
    appendAuditEvent: async (event: (typeof events)[number]) => {
      events.push(event);
      return event;
    },
    auditEvents: {
      findLatestAuditEvent: async (query: { eventType: string; entityId: string }) =>
        events.findLast(
          (event) => event.eventType === query.eventType && event.entityId === query.entityId,
        ),
    },
  } as unknown as Parameters<typeof recordSubmittedCv>[0] &
    Parameters<typeof readSubmittedCv>[0]["storage"];
  return { events, storage };
}

describe("a run on a submitted CV", () => {
  it("gets one round, and other runs keep their own limit", async () => {
    const { storage } = history();
    await recordSubmittedCv(storage, "workspace", "run", cv(migration));
    const at = { storage, workspaceId: "workspace" };
    const budget = { maxRounds: 2, maxCostUsd: 3 };

    expect(await submittedCvBudget({ ...at, runId: "run" }, budget)).toEqual({
      maxRounds: 1,
      maxCostUsd: 3,
    });
    expect(await submittedCvBudget({ ...at, runId: "other" }, budget)).toBe(budget);
  });

  it("stops rather than write a CV when the submitted one cannot be read", async () => {
    const { events, storage } = history();
    await recordSubmittedCv(storage, "workspace", "run", cv(migration));
    (events[0] as { payload: unknown }).payload = {};
    await expect(
      readSubmittedCv({ storage, workspaceId: "workspace", runId: "run" }),
    ).rejects.toThrow("cannot be read");
  });

  it.each([true, false])(
    "uses the CV as its first draft, writer unasked (loop: %s)",
    async (loop) => {
      const roles: string[] = [];
      const { storage } = history();
      const submitted = withRunPassageIds(
        material,
        cv(migration, ["Led a team of 90.", ["E2"]], ["Wrote the pricing service.", ["E3"]]),
      );
      expect(submitted.sections[1]?.lines[0]?.sources).toEqual(["migration"]);
      await recordSubmittedCv(storage, "workspace", "run", submitted);
      const author: AuthorAgent = createRecordedAuthorAgent(
        context,
        { company: "anthropic", modelId: "writer" },
        {
          promptContext: context,
          dataPolicy: () => ({}),
          submittedCv: (runId: string) =>
            readSubmittedCv({ storage, workspaceId: "workspace", runId }),
          createAdapter: async (company: string, modelId: string, role: string) => ({
            execute: async (request: ModelRequest<JsonObject>) => {
              roles.push(role);
              const lines = request.input.lines as { id: string; text: string }[];
              return {
                // The fact reader finds the third line wrong; code already refused the figure.
                output: {
                  lines: lines.map(({ id, text }) => ({
                    id,
                    problems: text.startsWith("Wrote")
                      ? [{ words: "pricing", reason: "Not what it says." }]
                      : [],
                  })),
                },
                provider: company,
                company,
                modelId,
                usage: { inputTokens: 10, outputTokens: 1, totalTokens: 11 },
                cost: { estimatedUsd: 0.1 },
              } as unknown as ModelResponse<JsonObject>;
            },
          }),
        } as unknown as Parameters<typeof createRecordedAuthorAgent>[2],
        loop,
      );
      const request: AuthorRequest = {
        executionId: "execution",
        runId: "run",
        round: 1,
        context,
        currentArtifact: null,
        findings: [],
        retrievedEvidence: [...evidence].reverse(),
      };

      const execution = await author.execute(request);

      expect(roles).toEqual(["critic"]);
      expect(execution).toMatchObject({ provider: "candidate-assistant", estimatedUsd: 0.1 });
      const texts = execution.output.sections.flatMap(({ blocks }) =>
        blocks.map(({ text }) => text),
      );
      expect(texts).toEqual([
        "Ada Example, ada@example.com",
        "Led the billing migration at Northwind in March 2021.",
      ]);
      expect(execution.output.claims[1]?.evidence[0]?.excerpt).toContain("billing migration");
      expect(execution.outputFindings?.map(({ message }) => message).join(" ")).toContain(
        "Led a team of 90.",
      );
    },
  );
});
