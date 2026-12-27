import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AuthorRequest } from "@draft-loop/orchestrator";
import type { JsonObject, ModelRequest, ModelResponse } from "@draft-loop/providers";
import type { DraftArtifact } from "@draft-loop/schemas";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createProviderApplicationPlanner } from "../application-plan-agent.js";
import { measurePageFit } from "../author-page-fit.js";
import { createRecordedAuthorAgent } from "../run-author-input.js";
import { draftNotes, freeRoomNote, printSizeNote, unprintedTitleNote } from "./draft-notes.js";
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
  ({ sections: [...sections], lines: [...lines], remove: [], answers: [] }) as JsonObject;
/** The fact reader with nothing to say: every line stands. */
const stands = (request: ModelRequest<JsonObject>): JsonObject => ({
  lines: (request.input.lines as { id: string }[]).map(({ id }) => ({ id, problems: [] })),
});
type Answer = JsonObject | ((request: ModelRequest<JsonObject>) => JsonObject);

function agent(writer: Answer[], reader: Answer[] = [], cost = 0.1, used = context) {
  const requests: ModelRequest<JsonObject>[] = [];
  const deps = {
    promptContext: used,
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
    used,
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
    ]);
    expect(JSON.stringify(requests[2]?.input.refused)).toContain("900");
    expect(execution).toMatchObject({ provider: "anthropic", modelId: "writer", inputTokens: 50 });
    expect(execution.estimatedUsd).toBeCloseTo(0.5);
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

  it("gives the reader the job's heading, and cites it for the dates it states", async () => {
    const { author, requests } = agent([edits([line("a", "Migration en mars 2021.", ["E2"])])]);
    const retrievedEvidence = [
      passage("job", "### Northwind — Lead — March 2021 to May 2022", 0),
      passage("work", "Led the billing migration.", 1),
    ];
    const { output } = await author.execute({ ...request(), retrievedEvidence });
    expect(requests[1]?.input).toMatchObject({
      passages: [{ id: "E1" }, { id: "E2", under: ["E1"] }],
      lines: [{ id: "a", sources: ["E2", "E1"], questions: [] }],
    });
    expect(output.claims[0]?.evidence).toHaveLength(2);
  });

  it("says a name left in the header's title does not print", async () => {
    const header = { id: "S1", title: "Ada Marsh", kind: "header" };
    const { output } = await agent([
      edits([line("a", "Cheffe de projet", ["E1"])], [header]),
    ]).author.execute(request());
    expect(unprintedTitleNote(output)).toContain('"Ada Marsh", does not print');
    const named = { ...output.sections[0], title: "Header" } as (typeof output.sections)[number];
    expect(unprintedTitleNote({ ...output, sections: [named] })).toBeUndefined();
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

  it("asks a revision to weigh the lines it took out", async () => {
    const first = await agent([
      edits([line("a", "Migration de facturation.", ["E1"]), line("b", "Service Kotlin.", ["E2"])]),
    ]).author.execute(request());
    const { author, requests } = agent([
      { sections: [], lines: [], remove: ["L1"], answers: [] },
      edits([line("L2", "Service de tarification en Kotlin.", ["E2"])], []),
    ]);
    await author.execute(
      request({ executionId: "execution-2", round: 2, currentArtifact: first.output }),
    );
    const notes = requests
      .filter(({ outputName }) => outputName === "cv_edits")
      .map(({ input }) => JSON.stringify(input.notes).includes('L1: \\"Migration de facturation.'));
    expect(notes).toEqual([false, true]);
  });

  it("hands on what the writer answered to the review, and what the person turned down", async () => {
    const first = await agent([
      edits([line("a", "Migration de facturation.", ["E1"]), line("b", "Service Kotlin.", ["E2"])]),
    ]).author.execute(request());
    const revise = (extra: Partial<AuthorRequest>) =>
      request({ executionId: "execution-2", round: 2, currentArtifact: first.output, ...extra });
    const asked = [
      { code: "one", severity: "error", message: "Say who used it." },
      { code: "two", severity: "warning", message: "Cut the first line." },
    ] as const;
    const reviewed = agent([
      {
        ...edits([line("L2", "Service Kotlin, en pilote chez deux analystes.", ["E2"])], []),
        answers: [{ finding: "F1", done: true, reason: "The analysts are named." }],
      },
      { ...edits([], []), answers: [{ finding: "F2", done: false, reason: "It is the lead." }] },
    ]);
    const { pointReplies } = await reviewed.author.execute(revise({ findings: asked }));
    expect(reviewed.requests[0]?.input.findings).toMatchObject([{ id: "F1" }, { id: "F2" }]);
    expect(pointReplies).toEqual([
      {
        point: "Say who used it.",
        from: "writer",
        done: true,
        reason: "The analysts are named.",
      },
      { point: "Cut the first line.", from: "writer", done: false, reason: "It is the lead." },
    ]);

    const decided = agent([]);
    const decision = (findingId: string, disposition: string, rationale: string) => ({
      findingId,
      disposition,
      rationale,
      severity: "error",
      target: { kind: "artifact", id: "artifact" },
      recommendedAction: "Review it.",
    });
    const { pointReplies: turnedDown } = await decided.author.execute(
      revise({
        pendingAdjudication: {
          report: {
            findings: asked.map(({ code, message }) => ({ id: code, rationale: message })),
          },
          plan: {
            decisions: [
              decision("one", "accept", "Good point."),
              decision("two", "reject", "I want that line."),
            ],
          },
          acceptedEffectOverrides: [],
        } as unknown as NonNullable<AuthorRequest["pendingAdjudication"]>,
      }),
    );
    expect(decided.requests[0]?.input.findings).toMatchObject([
      { id: "F1", problem: "Say who used it.", candidateSays: "Good point." },
    ]);
    expect(turnedDown).toEqual([
      {
        point: "Cut the first line.",
        from: "candidate",
        done: false,
        reason: "I want that line.",
      },
    ]);
  });

  it("fails with its bill when the first answer cannot be used", async () => {
    const { author } = agent([{ sections: "none" }]);
    await expect(author.execute(request())).rejects.toMatchObject({
      message: "The writer returned no usable CV.",
      retryable: true,
      billed: { usage: { inputTokens: 10 }, cost: { estimatedUsd: 0.1 } },
    });
  });

  it("reads one cached prefix on every turn of a run, and plans nothing first", async () => {
    vi.stubEnv(writingLoopSetting, "on");
    const { author, requests, deps } = agent([
      edits([line("a", "Migration de facturation.", ["E1"])]),
      edits([line("b", "Service Kotlin.", ["E2"])], []),
    ]);
    await author.execute(request());
    const prefixes = requests
      .filter(({ outputName }) => outputName === "cv_edits")
      .map(({ promptCache, input }) => ({
        system: promptCache?.systemPrompt,
        schemas: promptCache?.outputSchemas,
        input: Object.entries(input).slice(0, promptCache?.stableInputMembers),
      }));
    expect(prefixes.length).toBeGreaterThan(1);
    expect(prefixes.at(-1)).toEqual(prefixes[0]);

    const planner = createProviderApplicationPlanner({
      ...deps,
      author: { company: "anthropic", modelId: "writer" },
      critic: { company: "openai", modelId: "reader" },
      userError: (message: string) => new Error(message),
    } as unknown as Parameters<typeof createProviderApplicationPlanner>[0]);
    expect(planner.applies(context)).toBe(false);
    vi.stubEnv(writingLoopSetting, "off");
    expect(planner.applies(context)).toBe(true);
  });

  it("stops after three turns on a draft and two on a revision", async () => {
    const restless = (id: string): Answer[] =>
      ["un", "deux", "trois", "quatre"].map((word) =>
        edits([line(id, `Service Kotlin, essai ${word}.`, ["E2"])]),
      );
    const turns = (requests: readonly ModelRequest<JsonObject>[]) =>
      requests
        .filter(({ outputName }) => outputName === "cv_edits")
        .map(({ input }) => input.turnsLeft);
    const noisy = {
      ...context,
      outputConstraints: { format: "pdf", requiredSections: ["skills"] },
    };
    const deps = { context: noisy } as unknown as Partial<AuthorRequest>;
    const first = agent(restless("a"), [], 0.1, noisy as unknown as ContextSnapshot);
    const { output } = await first.author.execute(request(deps));
    expect(turns(first.requests)).toEqual([2, 1, 0]);

    const second = agent(restless("L1"), [], 0.1, noisy as unknown as ContextSnapshot);
    await second.author.execute(
      request({ ...deps, executionId: "execution-2", round: 2, currentArtifact: output }),
    );
    expect(turns(second.requests)).toEqual([1, 0]);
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
    // One page, both ends of the second page, every size around its full end, and well past it.
    const sizes = [1, 31, 32, 34, 45, 55, 56, 59, 60, 61, 62, 63, 64, 65, 66, 90];
    const notes = sizes.map((size) => {
      const artifact = cvOf(size);
      const { pages, targetPages } = measurePageFit(artifact, "two-page");
      return {
        fits: pages <= targetPages,
        note: printSizeNote(artifact, "two-page"),
        room: freeRoomNote(artifact, "two-page"),
        pages,
      };
    });
    expect(notes[0]?.note).toBeUndefined();
    const last = notes.filter(({ fits }) => fits).at(-1);
    expect(last?.note).toMatch(/only at 9(\.25)? points.*about \d+ printed lines.*at 10 points/u);
    // Half a point under the wanted size is already a page more crowded than it needs to be.
    expect(notes.some(({ note }) => /only at 9\.(5|75) points/u.test(note ?? ""))).toBe(true);
    // A CV past its pages is told how many lines to remove instead.
    expect(notes.at(-1)).toMatchObject({ fits: false, note: undefined, room: undefined });

    // The empty end of the last page is told only where one page or a full one leaves it.
    const secondPage = notes.filter(({ pages, fits }) => pages === 2 && fits);
    expect(secondPage.some(({ room }) => /about \d+ empty lines/u.test(room ?? ""))).toBe(true);
    expect(secondPage.every(({ note, room }) => note === undefined || room === undefined)).toBe(
      true,
    );
    expect(notes[0]?.room).toBeUndefined();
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

  it("names a job heading with nothing under it, and no heading that opens something", async () => {
    const { output } = await agent([edits([line("a", "Migration.", ["E1"])])]).author.execute(
      request(),
    );
    const texts = [
      "Northwind | Engineer | Jun 2022 to Jun 2024, Lyon",
      "Moved the billing service.",
      "Independent | Study and prototypes | Jun 2020 to May 2022, Lyon",
      "Own products | Jan 2018 to May 2020",
      "Parcel map | example.com/map | from March 2018",
      "Depot planner.",
      "Contoso | Developer | 2014 to 2017",
    ];
    const [section] = output.sections;
    const notes = draftNotes({
      artifact: {
        ...output,
        sections: [
          {
            ...section,
            kind: "experience",
            blocks: texts.map((text, index) => ({
              id: `b${index}`,
              type: "paragraph",
              text,
              claimIds: [],
            })),
          },
        ],
      } as unknown as DraftArtifact,
      context,
      nameOf: (id) => id,
    });
    expect(
      notes.filter((note) => note.includes("nothing under it")).map((note) => note.split(":")[0]),
    ).toEqual(["b2", "b6"]);
  });
});
