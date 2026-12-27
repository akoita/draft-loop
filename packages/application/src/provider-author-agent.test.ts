import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AuthorRequest } from "@draft-loop/orchestrator";
import type {
  JsonObject,
  ModelRequest,
  ModelResponse,
  UserSessionProcessRunner,
} from "@draft-loop/providers";
import { type DraftArtifact, draftArtifactSchema } from "@draft-loop/schemas";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { authorRevisionInstructions } from "./author-adjudication.js";
import { resetAuthorRevisionMemoryForTests } from "./author-revision-memory.js";
import { createTestApplicationDriver, openTestHistory } from "./embedded-test-support.js";
import { authorEvidenceReferenceTableInstructions } from "./provider-artifact-input.js";
import { createProviderAuthorAgent } from "./provider-author-agent.js";
import { buildRoleFrame } from "./role-frame.js";

const evidence: readonly ScoredEvidenceChunk[] = [
  {
    id: "chunk",
    workspaceId: "workspace",
    sourceId: "source",
    ordinal: 0,
    lineStart: 1,
    lineEnd: 1,
    checksum: "b".repeat(64),
    text: "Built TypeScript tools in 2021.",
    rank: 0,
  },
];

const context = {
  id: "context",
  language: "en",
  evidenceManifest: [{ id: "source", path: "/private/resume.md", checksum: "a".repeat(64) }],
  requirements: [{ id: "requirement", text: "TypeScript tools" }],
  outputConstraints: { requiredSections: [] },
  modelConfiguration: { author: { promptTemplateVersion: "cli-author-v3" } },
} as unknown as ContextSnapshot;

const retryFeedback = {
  failureCode: "invalid-response",
  failureStage: "factual-invariant-rejection",
  diagnostics: [{ code: "factual_invariant_violation", path: "sections.0.blocks.0.claims.0.text" }],
} as const;

/** A model-facing proposal: the author cites `E1`, the request-local alias of "chunk". */
function proposal(text: string): JsonObject {
  return {
    sections: [
      {
        title: "Summary",
        kind: "summary",
        blocks: [
          {
            type: "paragraph",
            text,
            claims: [{ text, substantive: true, evidenceChunkIds: ["E1"] }],
          },
        ],
      },
    ],
  };
}

function previousArtifact(): DraftArtifact {
  return draftArtifactSchema.parse({
    schemaVersion: 1,
    id: "artifact-previous",
    version: 1,
    parentVersionId: null,
    createdAt: "2026-09-27T00:00:00.000Z",
    language: "en",
    sections: [
      {
        id: "section-previous",
        title: "Experience",
        kind: "experience",
        order: 0,
        blocks: [
          {
            id: "block-previous",
            type: "bullet",
            text: acceptedText,
            claimIds: ["claim-previous"],
          },
        ],
      },
    ],
    claims: [
      {
        id: "claim-previous",
        text: acceptedText,
        sectionId: "section-previous",
        blockId: "block-previous",
        substantive: true,
        status: "unverified",
        evidence: [
          {
            sourcePath: "/private/resume.md",
            sourceChecksum: "a".repeat(64),
            locator: "line:1",
            excerpt: "Built TypeScript tools in 2021.",
          },
        ],
      },
    ],
    decisions: [],
  });
}

const rejectedText = "Built TypeScript tools in 2023.";
const acceptedText = "Built TypeScript tools in 2021.";

/** An author agent over a fake adapter that answers with the queued proposals. */
function agent(
  outputs: JsonObject[],
  agentContext: ContextSnapshot = context,
  extraDeps: Partial<Parameters<typeof createProviderAuthorAgent>[0]> = {},
) {
  const requests: ModelRequest<JsonObject>[] = [];
  const author = createProviderAuthorAgent({
    ...extraDeps,
    context: agentContext,
    promptContext: agentContext,
    dataPolicy: () => ({
      allowTransmission: true,
      allowedCompanies: ["anthropic"],
      sensitiveData: true,
      sensitiveDataAcknowledged: true,
      requestedRetention: "ephemeral-request",
    }),
    createAdapter: async () => ({
      execute: async (request) => {
        requests.push(request);
        const output = outputs.shift();
        if (output === undefined) throw new Error("No queued author output.");
        return {
          output,
          contextSnapshotId: "context",
          provider: "anthropic",
          company: "anthropic",
          route: "anthropic-api",
          modelId: "test-model",
          providerRequestId: "request",
          structuredOutputSha256: "c".repeat(64),
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
          cost: { estimatedUsd: null },
        } satisfies ModelResponse<JsonObject>;
      },
    }),
    authorCompany: "anthropic",
    authorModel: "test-model",
    authorProposalCaptureDirectory: undefined,
    userError: (message) => new Error(message),
  });
  return { author, requests };
}

function request(
  runId: string,
  extra: Partial<Pick<AuthorRequest, "retryFeedback" | "currentArtifact">> = {},
): AuthorRequest {
  return {
    executionId: `${runId}-execution`,
    runId,
    round: 1,
    context,
    currentArtifact: null,
    findings: [],
    retrievedEvidence: evidence,
    ...extra,
  };
}

describe("provider author agent requirement coverage", () => {
  beforeEach(() => resetAuthorRevisionMemoryForTests());

  const v8Context = {
    ...context,
    modelConfiguration: { author: { promptTemplateVersion: "cli-author-v8" } },
  } as unknown as ContextSnapshot;
  const requirementCoverage: NonNullable<AuthorRequest["requirementCoverage"]> = [
    {
      requirementId: "requirement",
      verdict: "covered",
      rationale: "The block states the TypeScript tooling.",
      citedBlockIds: ["block-previous"],
    },
  ];

  it("sends the critic's verdicts with the artifact's own block ids when given", async () => {
    const { author, requests } = agent([proposal(acceptedText)], v8Context);
    await author.execute({
      ...request("run-coverage", { currentArtifact: previousArtifact() }),
      round: 2,
      requirementCoverage,
    });

    const input = requests[0]?.input as {
      readonly requirementCoverage?: unknown;
      readonly currentArtifact?: { readonly sections: { readonly blocks: { id: string }[] }[] };
    };
    expect(input.requirementCoverage).toEqual(requirementCoverage);
    expect(input.currentArtifact?.sections[0]?.blocks[0]?.id).toBe("block-previous");
    expect(requests[0]?.systemPrompt).toContain("When requirementCoverage is present");
  });

  it("sends no requirementCoverage when none is given", async () => {
    const { author, requests } = agent([proposal(acceptedText), proposal(acceptedText)], v8Context);
    await author.execute(request("run-no-coverage"));
    await author.execute({ ...request("run-empty-coverage"), requirementCoverage: [] });

    for (const sent of requests) expect(sent.input).not.toHaveProperty("requirementCoverage");
  });
});

describe("provider author agent repeated facts", () => {
  beforeEach(() => resetAuthorRevisionMemoryForTests());

  it("sends a v15 revision the repeated-fact findings with the guidance to act on them", async () => {
    const v15Context = {
      ...context,
      modelConfiguration: { author: { promptTemplateVersion: "cli-author-v15" } },
    } as unknown as ContextSnapshot;
    const repeated = {
      code: "repeated-fact",
      category: "quality",
      severity: "warning",
      message:
        "the same fact is stated in Summary and Experience; state it once, in the section where it fits best",
      claimId: "claim-previous",
      sectionId: "section-previous",
    } as const;
    // The patch the v15 revision tries first is refused, so the full revision follows.
    const { author, requests } = agent([{ edits: [] }, proposal(acceptedText)], v15Context);
    await author.execute({
      ...request("run-repeated", { currentArtifact: previousArtifact() }),
      round: 2,
      findings: [repeated],
    });

    expect(requests.length).toBeGreaterThan(0);
    for (const sent of requests) {
      expect((sent.input as { readonly findings?: unknown }).findings).toEqual([repeated]);
      expect(sent.systemPrompt).toContain("When findings include code repeated-fact");
    }
  });
});

describe("provider author agent placeholder header", () => {
  beforeEach(() => resetAuthorRevisionMemoryForTests());

  it("sends v16 and accepts a header of placeholders when the evidence names no one", async () => {
    const v16Context = {
      ...context,
      modelConfiguration: { author: { promptTemplateVersion: "cli-author-v16" } },
    } as unknown as ContextSnapshot;
    const withHeader = {
      sections: [
        {
          title: "Header",
          kind: "header",
          blocks: [
            { type: "paragraph", text: "[Your name]\n[Email] · [Phone] · [City]", claims: [] },
          ],
        },
        ...((proposal(acceptedText).sections as JsonObject[]) ?? []),
      ],
    } as JsonObject;
    const { author, requests } = agent([withHeader], v16Context);
    const { output: artifact } = await author.execute(request("run-placeholder-header"));

    expect(requests[0]?.systemPrompt).toContain("[Your name], [Email], [Phone] and [City]");
    expect(artifact.sections[0]).toMatchObject({ kind: "header" });
    expect(artifact.sections[0]?.blocks[0]?.text).toContain("[Your name]");
  });
});

describe("provider author agent revision", () => {
  beforeEach(() => resetAuthorRevisionMemoryForTests());

  it("puts the members that stay fixed across rounds ahead of per-call members", async () => {
    const { author, requests } = agent([proposal(acceptedText), proposal(acceptedText)]);
    await author.execute(request("run-cache"));
    await author.execute({
      ...request("run-cache", { currentArtifact: previousArtifact() }),
      executionId: "run-cache-round-2",
      round: 2,
    });

    const stable = [
      "context",
      "retrievedEvidence",
      "achievementPlan",
      "groundingGuide",
      "outputBudget",
    ];
    expect(Object.keys(requests[0]?.input ?? {}).slice(0, stable.length)).toEqual(stable);
    const [first, second] = requests.map((sent) => JSON.stringify(sent.input));
    const sharedPrefix = first?.slice(0, first.indexOf('"runId"'));
    expect(sharedPrefix?.length).toBeGreaterThan(0);
    expect(second?.startsWith(sharedPrefix ?? "-")).toBe(true);
  });

  it("gives every call one cached layout, with only the call's own instructions apart", async () => {
    const { author, requests } = agent([proposal(rejectedText), proposal(acceptedText)]);
    await expect(author.execute(request("run-layout"))).rejects.toThrow();
    await author.execute(request("run-layout", { retryFeedback }));

    const [first, retry] = requests;
    expect(first?.promptCache?.stableInputMembers).toBe(5);
    // The author's prefix lives five minutes (#2043); the adapter keeps it alive during a draft.
    expect(requests.every((sent) => sent.promptCache?.lifetime === "5m")).toBe(true);
    expect(retry?.promptCache?.systemPrompt).toBe(first?.promptCache?.systemPrompt);
    expect(retry?.promptCache?.systemPrompt).not.toContain(authorRevisionInstructions);
    expect(retry?.promptCache?.callInstructions).toContain(authorRevisionInstructions);
    for (const sent of requests) {
      const layout = sent.promptCache;
      const tail = `\n\n${authorEvidenceReferenceTableInstructions}`;
      expect(layout?.systemPrompt.endsWith(tail)).toBe(true);
      expect(
        `${layout?.systemPrompt.slice(0, -tail.length)}${layout?.callInstructions}${tail}`,
      ).toBe(sent.systemPrompt);
    }
  });

  it("sends a prior artifact with its reference table and resolution instruction", async () => {
    const { author, requests } = agent([proposal(acceptedText)]);
    await author.execute(request("run-reference-table", { currentArtifact: previousArtifact() }));

    const requestSent = requests[0];
    expect(requestSent?.systemPrompt).toContain(authorEvidenceReferenceTableInstructions);
    const currentArtifact = requestSent?.input.currentArtifact as {
      readonly evidenceEncoding?: string;
      readonly evidenceReferences?: Record<string, unknown>;
      readonly claims?: readonly {
        readonly evidence?: unknown;
        readonly evidenceReferenceIds?: readonly string[];
      }[];
    } | null;
    expect(currentArtifact).toMatchObject({ evidenceEncoding: "reference-table-v2" });
    const claim = currentArtifact?.claims?.[0];
    expect(claim).not.toHaveProperty("evidence");
    expect(claim?.evidenceReferenceIds).toEqual(["ref-1"]);
    // The chunk is in the request already: the entry names it by the id an edit cites (#4068).
    expect(currentArtifact?.evidenceReferences?.["ref-1"]).toEqual({
      locator: "line:1",
      retrievedEvidenceChunkId: "E1",
    });
  });

  it("sends the rejected proposal and a specific report to the next retry", async () => {
    const { author, requests } = agent([proposal(rejectedText), proposal(acceptedText)]);

    await expect(author.execute(request("run-1"))).rejects.toMatchObject({
      code: "invalid-response",
    });
    await expect(author.execute(request("run-1", { retryFeedback }))).resolves.toMatchObject({
      output: { version: 1 },
    });

    expect(requests[0]?.input).not.toHaveProperty("revision");
    expect(requests[0]?.systemPrompt).not.toContain(authorRevisionInstructions);
    expect(requests[1]?.systemPrompt).toContain(authorRevisionInstructions);
    expect(requests[1]?.input).toMatchObject({
      retryFeedback,
      revision: {
        rejectedProposal: proposal(rejectedText),
        report: [
          {
            path: "sections.0.blocks.0.claims.0.text",
            code: "factual_invariant_violation",
            text: rejectedText,
            problems: ['protected value "2023" is not stated in cited evidence'],
          },
        ],
      },
    });
  });

  it("sends no revision when nothing was remembered for the run and round", async () => {
    const { author, requests } = agent([proposal(rejectedText), proposal(acceptedText)]);

    await expect(author.execute(request("run-1"))).rejects.toThrow();
    await author.execute(request("run-2", { retryFeedback }));

    expect(requests[1]?.input).toHaveProperty("retryFeedback");
    expect(requests[1]?.input).not.toHaveProperty("revision");
    expect(requests[1]?.systemPrompt).not.toContain(authorRevisionInstructions);
  });

  it("sends a remembered revision once and replaces it after a further rejection", async () => {
    const secondRejection = "Built TypeScript tools in 2024.";
    const { author, requests } = agent([
      proposal(rejectedText),
      proposal(secondRejection),
      proposal(acceptedText),
      proposal(acceptedText),
    ]);

    await expect(author.execute(request("run-1"))).rejects.toThrow();
    await expect(author.execute(request("run-1", { retryFeedback }))).rejects.toThrow();
    await author.execute(request("run-1", { retryFeedback }));
    await author.execute(request("run-1", { retryFeedback }));

    expect(requests[2]?.input).toMatchObject({
      revision: { rejectedProposal: proposal(secondRejection) },
    });
    expect(requests[3]?.input).not.toHaveProperty("revision");
  });

  it("clears a remembered revision when a proposal is accepted", async () => {
    const { author, requests } = agent([
      proposal(rejectedText),
      proposal(acceptedText),
      proposal(acceptedText),
    ]);

    await expect(author.execute(request("run-1"))).rejects.toThrow();
    await author.execute(request("run-1"));
    await author.execute(request("run-1", { retryFeedback }));

    expect(requests[2]?.input).not.toHaveProperty("revision");
  });
});

describe("provider author agent grounded blocks", () => {
  beforeEach(() => resetAuthorRevisionMemoryForTests());

  function twoBlockProposal(): JsonObject {
    return {
      sections: [
        {
          title: "Experience",
          kind: "experience",
          blocks: [acceptedText, rejectedText].map((text) => ({
            type: "bullet",
            text,
            claims: [{ text, substantive: true, evidenceChunkIds: ["chunk"] }],
          })),
        },
      ],
    };
  }

  it("keeps the grounded blocks and reports the removed one as a warning", async () => {
    const { author } = agent([twoBlockProposal()]);

    const execution = await author.execute(request("run-1"));

    expect(execution.output.sections[0]?.blocks.map(({ text }) => text)).toEqual([acceptedText]);
    expect(execution.output.claims.map(({ text }) => text)).toEqual([acceptedText]);
    expect(execution.outputFindings).toEqual([
      expect.objectContaining({
        code: "ungrounded-author-content-dropped",
        severity: "warning",
        message: expect.stringMatching(/^1 draft block was removed because/u),
      }),
    ]);
    expect(JSON.stringify(execution.outputFindings)).not.toContain("2023");
  });

  it("blocks a draft whose Experience leaves out a dated role of the frame (#3483)", async () => {
    const roleFrame = async () =>
      buildRoleFrame([
        { id: "r1", subjectId: "s1", category: "role", value: "Analyst" },
        { id: "e1", subjectId: "s1", category: "employer", value: "Northwind" },
        { id: "d1", subjectId: "s1", category: "date", value: "2012 to 2015" },
      ] as never);
    const { author } = agent([twoBlockProposal()], context, { roleFrame });

    const execution = await author.execute(request("run-1"));

    expect(execution.outputFindings).toContainEqual(
      expect.objectContaining({ code: "experience-role-missing", severity: "error" }),
    );
  });

  it("writes a required section the draft lacks from the profile (#3914)", async () => {
    const roleFrame = async () => ({
      ...buildRoleFrame([]),
      sectionFacts: [
        {
          id: "k1",
          category: "skill" as const,
          value: "TypeScript",
          sources: [{ sourceId: "source", versionId: "v1", excerpt: "TypeScript" }],
        },
      ],
    });
    const withSkills = {
      ...context,
      jobDescription: "TypeScript tools",
      outputConstraints: { requiredSections: ["Skills"] },
    } as unknown as ContextSnapshot;
    const { author } = agent([twoBlockProposal()], withSkills, {
      roleFrame,
      fillMissingSelection: true,
    });

    const execution = await author.execute(request("run-1"));

    expect(execution.output.sections.at(-1)).toMatchObject({
      id: "section-added-skills",
      title: "Skills",
    });
    expect(execution.outputFindings).toContainEqual(
      expect.objectContaining({ code: "required-section-added", severity: "warning" }),
    );
  });

  it("does not add a flagged line again when no retrieved passage states it (#4004)", async () => {
    const added = "Chaired platform migrations";
    const base = previousArtifact();
    const withLine = {
      ...base,
      sections: base.sections.map((section) => ({
        ...section,
        blocks: [
          ...section.blocks,
          { id: "selection-added-e1", type: "bullet", text: added, claimIds: ["claim-added"] },
        ],
      })),
      claims: [
        ...base.claims,
        {
          id: "claim-added",
          text: added,
          sectionId: "section-previous",
          blockId: "selection-added-e1",
          substantive: true,
          status: "unverified",
          evidence: [{ sourcePath: "career-profile/source/source", excerpt: "TypeScript tools" }],
        },
      ],
    } as unknown as DraftArtifact;
    const selectionFills = () =>
      [
        {
          id: "e1",
          action: { basis: "inferred", value: added, readsFrom: {} },
          tier: "must-include",
          evidence: [{ sourcePath: "career-profile/source/source", excerpt: "TypeScript tools" }],
        },
      ] as never;
    const { author, requests } = agent([twoBlockProposal()], context, {
      fillMissingSelection: true,
      selectionFills,
      selectionMustInclude: selectionFills,
    });

    const flagged = await author.execute({
      ...request("run-1", { currentArtifact: withLine }),
      findings: [
        { code: "overstated", severity: "error", message: "Not shown.", claimId: "claim-added" },
      ],
    });
    expect(JSON.stringify(flagged.output.sections)).not.toContain(added);
    expect(flagged.outputFindings).toContainEqual(
      expect.objectContaining({ code: "selection-entry-flagged", severity: "warning" }),
    );
    expect(flagged.outputFindings?.map(({ code }) => code)).not.toContain(
      "selection-entry-missing",
    );

    const { author: again, requests: seen } = agent([twoBlockProposal()], context, {
      fillMissingSelection: true,
      selectionFills,
    });
    const kept = await again.execute(request("run-2", { currentArtifact: withLine }));
    expect(JSON.stringify(kept.output.sections)).toContain(added);
    expect(requests).toHaveLength(1);
    expect(JSON.stringify(seen[0]?.input)).not.toContain(added);
  });

  it("adds no warning when every block is grounded", async () => {
    const { author } = agent([proposal(acceptedText)]);

    const execution = await author.execute(request("run-1"));

    expect(execution).not.toHaveProperty("outputFindings");
  });

  it("still rejects a proposal with no grounded block left", async () => {
    const { author } = agent([proposal(rejectedText)]);

    await expect(author.execute(request("run-1"))).rejects.toMatchObject({
      failureStage: "factual-invariant-rejection",
    });
  });
});

describe("local driver author revision", () => {
  const roots: string[] = [];
  beforeEach(() => resetAuthorRevisionMemoryForTests());
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  /** Everything the run saved, as text. */
  async function savedHistory(root: string, runId: string): Promise<string> {
    const storage = openTestHistory(root);
    const workspaceId = (await storage.getRun(runId))?.workspaceId ?? "";
    return JSON.stringify([
      await storage.listRunSnapshots(runId),
      await storage.listExecutions(runId),
      await storage.listAuditEvents(workspaceId),
    ]);
  }

  async function run(options: { readonly restartBeforeRetry: boolean }) {
    const root = await mkdtemp(join(tmpdir(), "author-revision-"));
    roots.push(root);
    const silent = { write: () => undefined };
    const inputs: Record<string, unknown>[] = [];
    const systemPrompts: string[] = [];
    const author: UserSessionProcessRunner = vi.fn(async (_command, args, runOptions) => {
      const input = JSON.parse(runOptions.stdin) as Record<string, unknown>;
      inputs.push(input);
      systemPrompts.push(args[args.indexOf("--system-prompt") + 1] ?? "");
      const chunks = input.retrievedEvidence as { id: string; text: string }[];
      const id = chunks.find((chunk) => chunk.text.includes("Built local-first"))?.id;
      if (!id) throw new Error("Missing selected evidence");
      const text =
        inputs.length === 1
          ? "Built 999 TypeScript tools with deterministic testing."
          : "Built local-first TypeScript tools with deterministic testing.";
      return {
        exitCode: 0,
        stderr: "",
        stdout: JSON.stringify({
          type: "result",
          subtype: "success",
          is_error: false,
          session_id: `author-${inputs.length}`,
          usage: { input_tokens: 100, output_tokens: 200 },
          structured_output: {
            sections: [
              {
                title: "Summary",
                kind: "summary",
                blocks: [
                  {
                    type: "paragraph",
                    text,
                    claims: [{ text, substantive: true, evidenceChunkIds: [id] }],
                  },
                ],
              },
            ],
          },
        }),
      };
    });
    const critic: UserSessionProcessRunner = vi.fn(async (_command, args) => {
      const outputPath = args[args.indexOf("--output-last-message") + 1];
      if (!outputPath) throw new Error("Missing output path");
      await writeFile(outputPath, JSON.stringify({ findings: [] }));
      return {
        exitCode: 0,
        stderr: "",
        stdout: [
          JSON.stringify({ type: "thread.started", thread_id: "critic-thread" }),
          JSON.stringify({
            type: "turn.completed",
            usage: { input_tokens: 100, output_tokens: 10 },
          }),
        ].join("\n"),
      };
    });
    const driver = createTestApplicationDriver({
      applicationPlan: false,
      providerAuthModeConfiguration: { anthropic: "user-session", openai: "user-session" },
      userSessionRunners: { anthropic: author, openai: critic },
    });
    await mkdir(join(root, "evidence"));
    await writeFile(join(root, "job.md"), "TypeScript tools");
    await writeFile(
      join(root, "evidence", "resume.md"),
      "Built local-first TypeScript tools with deterministic testing.",
    );
    await driver.initialize({ root, jobDescription: "job.md", sources: "evidence" }, silent);
    const failed = await driver.start({ root, allowProviderData: true }, silent);
    if (options.restartBeforeRetry) resetAuthorRevisionMemoryForTests();
    const recovered = await driver.resume(
      { root, runId: failed.runId, allowProviderData: true },
      silent,
    );
    return { root, failed, recovered, inputs, systemPrompts };
  }

  it("revises the rejected proposal in process and keeps run history content-free", async () => {
    const { root, failed, recovered, inputs, systemPrompts } = await run({
      restartBeforeRetry: false,
    });

    expect(failed).toMatchObject({
      state: "provider-error",
      lastError: { failureStage: "factual-invariant-rejection" },
    });
    expect(recovered.state, JSON.stringify(recovered.lastError)).toBe("awaiting-approval");
    expect(inputs).toHaveLength(2);
    expect(inputs[0]).not.toHaveProperty("revision");
    expect(inputs[1]).toMatchObject({
      retryFeedback: { failureStage: "factual-invariant-rejection" },
      revision: {
        rejectedProposal: {
          sections: [
            { blocks: [{ text: "Built 999 TypeScript tools with deterministic testing." }] },
          ],
        },
        report: expect.arrayContaining([
          expect.objectContaining({
            code: "factual_invariant_violation",
            problems: ['protected value "999" is not stated in cited evidence'],
          }),
        ]),
      },
    });
    expect(JSON.stringify(inputs[1]?.retryFeedback)).not.toContain("999");
    expect(systemPrompts[0]).not.toContain(authorRevisionInstructions);
    expect(systemPrompts[1]).toContain(
      "Revise revision.rejectedProposal rather than starting over",
    );
    expect(systemPrompts[1]).toContain("descriptive capitalized multiword terms may vary");
    for (const snapshot of [failed, recovered]) {
      expect(JSON.stringify(snapshot)).not.toContain("Built 999");
      expect(JSON.stringify(snapshot)).not.toContain("is not stated in cited evidence");
    }
    const persisted = await savedHistory(root, recovered.runId);
    // The scan sees stored content: the accepted artifact text is persisted.
    expect(persisted).toContain("Built local-first TypeScript tools");
    expect(persisted).not.toContain("Built 999");
    expect(persisted).not.toContain("is not stated in cited evidence");
  });

  it("falls back to content-free retry feedback after a restart", async () => {
    const { recovered, inputs, systemPrompts } = await run({ restartBeforeRetry: true });

    expect(recovered.state, JSON.stringify(recovered.lastError)).toBe("awaiting-approval");
    expect(inputs[1]).toHaveProperty("retryFeedback");
    expect(inputs[1]).not.toHaveProperty("revision");
    expect(systemPrompts[1]).not.toContain(authorRevisionInstructions);
  });
});

describe("provider author agent document language", () => {
  beforeEach(() => resetAuthorRevisionMemoryForTests());

  it("asks for the run's language after the run-stable prefix, and adds nothing for English", async () => {
    const french = { ...context, language: "fr" } as ContextSnapshot;
    const english = { ...context, language: "en" } as ContextSnapshot;
    const inFrench = agent([proposal(acceptedText)], french);
    const inEnglish = agent([proposal(acceptedText)], english);
    await inFrench.author.execute(request("run-french"));
    await inEnglish.author.execute(request("run-english"));

    const [sentFrench] = inFrench.requests;
    const [sentEnglish] = inEnglish.requests;
    expect(sentFrench?.promptCache?.callInstructions).toContain("in French (fr)");
    expect(sentFrench?.systemPrompt).toContain("in French (fr)");
    expect(sentFrench?.promptCache?.systemPrompt).toBe(sentEnglish?.promptCache?.systemPrompt);
    expect(sentEnglish?.systemPrompt).not.toContain("conventions for dates");
  });
});

describe("provider author agent with the evidence map (#2983)", () => {
  beforeEach(() => resetAuthorRevisionMemoryForTests());

  it("plans each requirement with the map's preferred chunk when given", async () => {
    const other = {
      ...(evidence[0] as ScoredEvidenceChunk),
      id: "other",
      text: "Shipped internal developer tooling.",
      rank: 1,
    };
    const preferredEvidence = vi.fn(async () => new Map([["requirement", ["other"]]]));
    const { author, requests } = agent([], context, { preferredEvidence });
    await author
      .execute({ ...request("run-map"), retrievedEvidence: [...evidence, other] })
      .catch(() => undefined);
    expect(preferredEvidence).toHaveBeenCalled();
    const plan = JSON.stringify(
      (requests[0]?.input as { readonly achievementPlan?: unknown } | undefined)?.achievementPlan,
    );
    // Evidence goes to the model under request-local aliases: "other" is the second, E2.
    expect(plan).toContain("E2");
    expect(plan).not.toContain("E1");
  });
});
