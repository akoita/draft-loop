import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AuthorRequest } from "@draft-loop/orchestrator";
import type { JsonObject, ModelRequest, ModelResponse } from "@draft-loop/providers";
import type { DraftArtifact } from "@draft-loop/schemas";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createProviderApplicationPlanner } from "../application-plan-agent.js";
import { measurePageFit } from "../author-page-fit.js";
import { createRecordedAuthorAgent } from "../run-author-input.js";
import { draftNotes, printSizeNote } from "./draft-notes.js";
import { writingLoopEnabled, writingLoopSetting } from "./setting.js";

// An invented career.
const passage = (id: string, text: string, ordinal: number): ScoredEvidenceChunk => ({
  id,
  workspaceId: "workspace",
  sourceId: "source",
  ordinal,
  lineStart: ordinal + 1,
  lineEnd: ordinal + 1,
  checksum: "b".repeat(64),
  text,
  rank: ordinal,
});
const evidence = [
  passage("migration", "Led the billing migration at Northwind, March 2021, team of four.", 0),
  passage("pricing", "Wrote the pricing service in Kotlin, piloted by two analysts.", 1),
];
const context = {
  id: "context",
  language: "fr",
  evidenceManifest: [{ id: "source", path: "/private/resume.md", checksum: "a".repeat(64) }],
  requirements: [{ id: "requirement", text: "Kotlin" }],
  outputConstraints: { format: "pdf", requiredSections: [] },
  modelConfiguration: {
    author: {
      company: "anthropic",
      modelId: "writer",
      promptTemplateVersion: "cli-author-v28",
    },
    critic: { company: "openai", modelId: "reader", promptTemplateVersion: "cli-critic-v12" },
  },
} as unknown as ContextSnapshot;

const section = { id: "S1", title: "Expérience", kind: "experience" };
const line = (id: string, text: string, sources: readonly string[]) => ({
  id,
  section: "S1",
  after: "",
  type: "bullet",
  text,
  sources: [...sources],
});
const edits = (lines: readonly JsonObject[], sections: readonly JsonObject[] = [section]) =>
  ({ sections: [...sections], lines: [...lines], remove: [] }) as JsonObject;
const firstReading: JsonObject = {
  remembered: ["Moved a billing system."],
  targets: "Backend work.",
  unproven: ["Kotlin"],
  hardToRead: [],
  wouldCall: "maybe",
  why: "One strong line.",
};
/** The critic's model with nothing to say: every line stands and the review has no point. */
const stands = (request: ModelRequest<JsonObject>): JsonObject =>
  request.outputName === "recruiter_review"
    ? { needs: [], points: [], coverageJudgements: [] }
    : request.outputName === "first_reading"
      ? firstReading
      : {
          lines: (request.input.lines as { id: string }[]).map(({ id }) => ({ id, problems: [] })),
        };
type Answer = JsonObject | ((request: ModelRequest<JsonObject>) => JsonObject);

function agent(writer: Answer[], reader: Answer[] = [], cost = 0.1) {
  const requests: ModelRequest<JsonObject>[] = [];
  const deps = {
    promptContext: context,
    dataPolicy: (company: string) => ({
      allowTransmission: true as const,
      allowedCompanies: [company],
      sensitiveData: true,
      sensitiveDataAcknowledged: true,
      requestedRetention: "ephemeral-request" as const,
    }),
    createAdapter: async (company: string, modelId: string, role: "author" | "critic") => ({
      execute: async (request: ModelRequest<JsonObject>) => {
        requests.push(request);
        const answer =
          role === "author" ? (writer.shift() ?? edits([], [])) : (reader.shift() ?? stands);
        return {
          output: typeof answer === "function" ? answer(request) : answer,
          contextSnapshotId: "context",
          provider: company,
          company,
          route: `${company}-api`,
          modelId,
          providerRequestId: "request",
          structuredOutputSha256: "c".repeat(64),
          usage: { inputTokens: 10, outputTokens: 1, totalTokens: 11 },
          cost: { estimatedUsd: cost },
        } as unknown as ModelResponse<JsonObject>;
      },
    }),
    authorProposalCaptureDirectory: undefined,
  } as unknown as Parameters<typeof createRecordedAuthorAgent>[2];
  const author = createRecordedAuthorAgent(
    context,
    { company: "anthropic", modelId: "writer" },
    deps,
    true,
  );
  return { author, requests, deps };
}

const request = (extra: Partial<AuthorRequest> = {}): AuthorRequest => ({
  executionId: "execution",
  runId: "run",
  round: 1,
  context,
  currentArtifact: null,
  findings: [],
  retrievedEvidence: evidence,
  ...extra,
});
const texts = ({ sections }: DraftArtifact) =>
  sections.flatMap(({ blocks }) => blocks.map(({ text }) => text));

afterEach(() => vi.unstubAllEnvs());

describe("the writing loop's setting", () => {
  it("is off unless asked for", () => {
    expect(writingLoopEnabled({})).toBe(false);
    expect(writingLoopEnabled({ [writingLoopSetting]: " On " })).toBe(true);
  });
});

describe("the writing loop as the run's author", () => {
  it("returns the writer's own words, cited, and the whole bill", async () => {
    const { author, requests } = agent([
      edits([
        line("a", "Pilotage de la migration de facturation chez Northwind en mars 2021.", ["E1"]),
        line("b", "Service de tarification en Kotlin, utilisé par 900 analystes.", ["E2"]),
      ]),
      edits([line("b", "Service de tarification en Kotlin, en pilote.", ["E2"])], []),
    ]);
    const execution = await author.execute(request());

    expect(texts(execution.output)).toEqual([
      "Pilotage de la migration de facturation chez Northwind en mars 2021.",
      "Service de tarification en Kotlin, en pilote.",
    ]);
    expect(execution.output.claims.map(({ evidence: [cited] }) => cited?.excerpt)).toEqual(
      evidence.map(({ text }) => text),
    );
    expect(requests.map(({ outputName }) => outputName)).toEqual([
      "cv_edits",
      "line_reading",
      "cv_edits",
      "line_reading",
      "cv_edits",
      "first_reading",
      "recruiter_review",
    ]);
    expect(JSON.stringify(requests[2]?.input.refused)).toContain("900");
    expect(execution).toMatchObject({ provider: "anthropic", modelId: "writer", inputTokens: 70 });
    expect(execution.estimatedUsd).toBeCloseTo(0.7);
    expect(execution.outputFindings).toBeUndefined();
  });

  it("sends the reader only the lines code accepted, with their passages", async () => {
    const { author, requests } = agent([
      edits([line("a", "Migration de facturation.", ["E1"]), line("b", "En 1987.", ["E2"])]),
    ]);
    await author.execute(request());
    expect(requests[1]?.model.company).toBe("openai");
    expect(requests[1]?.input).toMatchObject({
      passages: [{ id: "E1", text: evidence[0]?.text }],
      lines: [{ id: "a", sources: ["E1"] }],
    });
  });

  it("reports a line it left out instead of rewriting it", async () => {
    const refusal = {
      lines: [
        { id: "b", problems: [{ words: "production", reason: "The passage says piloted." }] },
        { id: "a", problems: [] },
      ],
    };
    const { author } = agent(
      [
        edits([
          line("a", "Migration de facturation.", ["E1"]),
          line("b", "Service de tarification en production.", ["E2"]),
        ]),
      ],
      [refusal],
    );
    const { output, outputFindings } = await author.execute(request());
    expect(texts(output)).toEqual(["Migration de facturation."]);
    expect(outputFindings).toMatchObject([
      { code: "line-left-out", message: expect.stringContaining("The passage says piloted.") },
    ]);
  });

  it("revises the draft it is given and keeps a source the run did not retrieve", async () => {
    const first = await agent([
      edits([line("a", "Migration de facturation.", ["E1"]), line("b", "Service Kotlin.", ["E2"])]),
    ]).author.execute(request());
    const own = { sourcePath: "candidate-edit", excerpt: "Je parle portugais." };
    const [claim, ...claims] = first.output.claims;
    if (claim === undefined) throw new Error("The draft has no claim.");
    const edited: DraftArtifact = {
      ...first.output,
      claims: [{ ...claim, evidence: [own] }, ...claims],
    };
    const { author, requests } = agent([
      edits([line("L2", "Service de tarification en Kotlin.", ["E2"])], []),
    ]);
    const { output, revisionMode } = await author.execute(
      request({
        executionId: "execution-2",
        round: 2,
        currentArtifact: edited,
        findings: [
          {
            code: "wording",
            severity: "warning",
            message: "Too short.",
            claimId: claims[0]?.id ?? "",
          },
        ],
      }),
    );
    expect(requests[0]?.input).toMatchObject({
      lines: [{ id: "L1", sources: ["K1"] }, { id: "L2" }],
      findings: [{ about: "L2", problem: "Too short." }],
      morePassages: [{ id: "K1", text: "Je parle portugais." }],
    });
    expect(output).toMatchObject({ version: 2, parentVersionId: edited.id });
    expect(texts(output)).toEqual([
      "Migration de facturation.",
      "Service de tarification en Kotlin.",
    ]);
    expect(output.claims[0]?.evidence).toEqual([own]);
    expect(revisionMode).toBe("full");
  });

  it("asks a revision once to weigh the lines it took out", async () => {
    const first = await agent([
      edits([line("a", "Migration de facturation.", ["E1"]), line("b", "Service Kotlin.", ["E2"])]),
    ]).author.execute(request());
    const { author, requests } = agent([
      { sections: [], lines: [], remove: ["L1"] },
      edits([line("L2", "Service de tarification en Kotlin.", ["E2"])], []),
    ]);
    await author.execute(
      request({ executionId: "execution-2", round: 2, currentArtifact: first.output }),
    );
    const notes = requests
      .filter(({ outputName }) => outputName === "cv_edits")
      .map(({ input }) => JSON.stringify(input.notes).includes('L1: \\"Migration de facturation.'));
    expect(notes).toEqual([false, true, false]);
  });

  it("has a first draft reviewed once while the writer can still answer", async () => {
    const { author, requests } = agent(
      [
        edits([line("a", "Migration de facturation.", ["E1"])]),
        edits([], []),
        edits([line("b", "Service de tarification en Kotlin, en pilote.", ["E2"])], []),
      ],
      [
        stands,
        stands,
        {
          points: [
            {
              kind: "missing-proof",
              line: "a",
              problem: "The pricing service is missing.",
              action: "Add it.",
              proof: "piloted by two analysts",
              source: "E2",
              makeRoom: "",
              addsWeakness: false,
              blocking: true,
            },
          ],
          coverageJudgements: [],
        },
      ],
    );
    const { output } = await author.execute(request());

    expect(texts(output)).toEqual([
      "Migration de facturation.",
      "Service de tarification en Kotlin, en pilote.",
    ]);
    const reviews = requests.filter(({ outputName }) => outputName === "recruiter_review");
    expect(reviews.map(({ input }) => input.lines)).toMatchObject([[{ id: "a" }]]);
    const answer = requests[requests.indexOf(reviews[0] as (typeof requests)[number]) + 1];
    expect(JSON.stringify(answer?.input.notes)).toMatch(
      /about a: The pricing service is missing.*piloted by two analysts/u,
    );

    const revision = agent([edits([], [])]);
    await revision.author.execute(
      request({ executionId: "execution-2", round: 2, currentArtifact: output }),
    );
    expect(revision.requests.map(({ outputName }) => outputName)).toEqual(["cv_edits"]);
  });

  it("has a revision's own mistakes corrected before it is finished, and nothing else", async () => {
    const first = await agent([
      edits([line("a", "Migration de facturation.", ["E1"]), line("b", "Service Kotlin.", ["E2"])]),
    ]).author.execute(request());
    const point = (kind: string, problem: string, blocking: boolean) => ({
      kind,
      line: "L2",
      problem,
      action: "Correct it.",
      proof: "",
      source: "",
      makeRoom: "",
      addsWeakness: false,
      blocking,
    });
    const { author, requests } = agent(
      [
        edits([line("L2", "Service de tarification en Kotlin, sans aucune erreur.", ["E2"])], []),
        edits([], []),
        edits([line("L2", "Service de tarification en Kotlin, en pilote.", ["E2"])], []),
      ],
      [
        stands,
        stands,
        {
          needs: [],
          points: [
            point("wrong-fact", "Promises no error.", false),
            point("opening", "Not aimed at the job.", true),
            point("weak-line", "Proves little.", false),
          ],
          coverageJudgements: [],
        },
      ],
    );
    const { output } = await author.execute(
      request({ executionId: "execution-2", round: 2, currentArtifact: first.output }),
    );

    expect(texts(output)).toContain("Service de tarification en Kotlin, en pilote.");
    const names = requests.map(({ outputName }) => outputName);
    expect(names.filter((name) => name === "recruiter_review")).toHaveLength(1);
    const answer = JSON.stringify(requests[names.indexOf("recruiter_review") + 1]?.input.notes);
    expect(answer).toContain("Promises no error.");
    expect(answer).toContain("Not aimed at the job.");
    expect(answer).not.toContain("Proves little.");
  });

  it("tells the writer what the plan leads with, not what it would cut", async () => {
    const { author, requests } = agent([
      edits([line("L1", "Migration de la facturation chez Northwind.", ["E1"])]),
    ]);
    await author.execute(
      request({
        applicationPlan: {
          themes: [],
          leads: { summaryAngle: "Billing at scale", coreAreas: [] },
          cuts: [{ target: "Northwind", action: "compress", reason: "An older job." }],
        } as unknown as NonNullable<AuthorRequest["applicationPlan"]>,
      }),
    );
    expect(requests[0]?.input.applicationPlan).toEqual({
      themes: [],
      leads: { summaryAngle: "Billing at scale", coreAreas: [] },
    });
  });

  it("fails with its bill when the first answer cannot be used", async () => {
    const { author } = agent([{ sections: "none" }]);
    await expect(author.execute(request())).rejects.toMatchObject({
      message: "The writer returned no usable CV.",
      retryable: true,
      billed: { usage: { inputTokens: 10 }, cost: { estimatedUsd: 0.1 } },
    });
  });

  it("shares the plan step's cached prefix", async () => {
    vi.stubEnv(writingLoopSetting, "on");
    const { author, requests, deps } = agent([edits([line("a", "Migration.", ["E1"])])]);
    await author.execute(request());
    const planner = createProviderApplicationPlanner({
      ...deps,
      author: { company: "anthropic", modelId: "writer" },
      critic: { company: "openai", modelId: "reader" },
      userError: (message: string) => new Error(message),
    } as unknown as Parameters<typeof createProviderApplicationPlanner>[0]);
    // The scripted answer is no plan; only what was sent matters here.
    await planner
      .plan(request() as unknown as Parameters<typeof planner.plan>[0])
      .catch(() => undefined);
    const [turn, plan] = [requests[0], requests.at(-1)];
    expect(plan?.outputName).toBe("application_plan");
    const prefix = (sent: typeof turn) => ({
      system: sent?.promptCache?.systemPrompt,
      schemas: sent?.promptCache?.outputSchemas,
      input: Object.entries(sent?.input ?? {}).slice(0, sent?.promptCache?.stableInputMembers),
    });
    expect(prefix(plan)).toEqual(prefix(turn));
  });
});

describe("the size a CV prints at", () => {
  const cvOf = (count: number): DraftArtifact => {
    const text = "Rebuilt an invented parcel map so that depot staff could plan a day of rounds. ";
    return {
      schemaVersion: 1,
      id: "artifact",
      language: "en",
      sections: [
        {
          id: "work",
          title: "Experience",
          kind: "experience",
          order: 0,
          blocks: Array.from({ length: count }, (_, index) => ({
            id: `block-${index}`,
            type: "bullet",
            text: text.repeat(2).trim(),
          })),
        },
      ],
      claims: [],
    } as unknown as DraftArtifact;
  };

  it("asks for cuts when two pages fit only in small print, and not otherwise", () => {
    const notes = Array.from({ length: 90 }, (_, index) => {
      const artifact = cvOf(index + 1);
      const { pages, targetPages } = measurePageFit(artifact, "two-page");
      return { fits: pages <= targetPages, note: printSizeNote(artifact, "two-page") };
    });
    expect(notes[0]?.note).toBeUndefined();
    const last = notes.filter(({ fits }) => fits).at(-1);
    expect(last?.note).toMatch(/only at 9(\.25)? points.*about \d+ printed lines/u);
    // A CV past its pages is told how many lines to remove instead.
    expect(notes.at(-1)).toEqual({ fits: false, note: undefined });
  });
});

describe("the notes on the whole CV", () => {
  it("names what is missing and which line opens a wall of bullets", async () => {
    const { output } = await agent([
      edits(
        ["a", "b", "c", "d", "e"].map((id) => line(id, `Migration de facturation ${id}.`, ["E1"])),
      ),
    ]).author.execute(request());
    const notes = draftNotes({
      artifact: output,
      context: {
        ...context,
        outputConstraints: { format: "pdf", requiredSections: ["Education"] },
      },
      nameOf: (id) => (id === output.sections[0]?.blocks[0]?.id ? "L1" : undefined),
    });
    expect(notes).toContain("The CV has no Education section, and one is required.");
    expect(notes).toContain("L1: 5 bullets in a row; keep the 4 strongest or merge.");
  });
});
