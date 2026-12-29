import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { CandidateKnowledgeRetrievalSourceVersionReference } from "@draft-loop/schemas";
import { describe, expect, it, vi } from "vitest";

import {
  candidateKnowledgeEvidenceSourceId,
  type candidateKnowledgeRuntimeRetrieval,
} from "./candidate-knowledge-retrieval.js";
import {
  createTestApplicationDriver,
  createTestKnowledge,
  openTestHistory,
} from "./embedded-test-support.js";
import { changeFactUsage } from "./fact-usage.js";
import { CliUserError } from "./local.js";
import { profileFactEvidenceIdPrefix } from "./profile-fact-evidence.js";
import { parseRunAuthorInputPayload } from "./run-author-input.js";
import {
  runCandidateProfileUnavailableMessage,
  withPinnedProfileFacts,
} from "./run-profile-fact-retrieval.js";
import { writeWorkspaceEvidenceMode } from "./workspace-evidence-mode.js";

interface JsonRecord {
  readonly [key: string]: unknown;
}

const silent = { write: () => undefined };
const evidenceLine = "Built local-first TypeScript tools with deterministic testing.";
const factText = `TypeScript\n${evidenceLine}`;

function localCompletion(output: JsonRecord, id: string): unknown {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      id,
      choices: [{ message: { content: JSON.stringify(output) } }],
      usage: { prompt_tokens: 120, completion_tokens: 40, total_tokens: 160 },
    }),
  };
}

function extractionProposal(sourceId: string): JsonRecord {
  return {
    schemaVersion: 1,
    facts: [
      {
        key: "skill-typescript",
        category: "skill",
        field: "skill",
        value: "TypeScript",
        evidence: [{ sourceId, quote: evidenceLine }],
      },
    ],
    issues: [],
  };
}

function authorProposal(evidenceId: string): JsonRecord {
  const summary = "TypeScript engineer building local-first tools with deterministic testing.";
  const experience = "Built local-first TypeScript tools with deterministic testing.";
  const skills = "TypeScript tools and deterministic testing.";
  const claim = (text: string) => ({ text, substantive: true, evidenceChunkIds: [evidenceId] });
  return {
    sections: [
      {
        title: "Summary",
        kind: "summary",
        blocks: [{ type: "paragraph", text: summary, claims: [claim(summary)] }],
      },
      {
        title: "Experience",
        kind: "experience",
        blocks: [{ type: "bullet", text: experience, claims: [claim(experience)] }],
      },
      {
        title: "Education",
        kind: "education",
        blocks: [{ type: "bullet", text: "Education information unavailable", claims: [] }],
      },
      {
        title: "Skills",
        kind: "skills",
        blocks: [{ type: "bullet", text: skills, claims: [claim(skills)] }],
      },
    ],
  };
}

interface AuthorInput {
  readonly retrievedEvidence: readonly ScoredEvidenceChunk[];
}

/** A workspace with a candidate knowledge base, a local author and a distinct local critic. */
async function profileWorkspace() {
  const root = await mkdtemp(join(tmpdir(), "draft-loop-profile-facts-"));
  await mkdir(join(root, "evidence"), { recursive: true });
  await writeFile(
    join(root, "job.md"),
    "Build TypeScript local-first tools with deterministic testing.\n",
    "utf8",
  );
  await writeFile(join(root, "evidence", "resume.md"), `${evidenceLine}\n`, "utf8");
  const storeRoot = join(root, "candidate-store");
  const candidatePath = join(root, "candidate.md");
  await writeFile(
    candidatePath,
    `Ada Lovelace\n\n${evidenceLine}\n\nMaintained deterministic testing suites for local-first tools.\n`,
    "utf8",
  );
  const ids = ["profile-store", "profile-ckb", "profile-source", "profile-version"];
  const service = createTestKnowledge({
    generateId: () => ids.shift() ?? "unexpected-id",
    now: () => "2026-10-10T08:00:00.000Z",
  });
  await service.initializeStore({ storeRoot });
  await service.importKnowledgeSourceFile({
    storeRoot,
    knowledgeBaseId: "profile-ckb",
    sourcePath: candidatePath,
  });

  const authorInputs: AuthorInput[] = [];
  const transport = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as {
      readonly model: string;
      readonly messages: readonly { readonly content: string }[];
    };
    if (body.model === "critic-model") return localCompletion({ findings: [] }, "critic");
    const input = JSON.parse(body.messages[1]?.content ?? "{}") as {
      readonly sources?: readonly { readonly id: string }[];
      readonly retrievedEvidence?: readonly ScoredEvidenceChunk[];
    };
    const source = input.sources?.[0];
    if (source !== undefined) return localCompletion(extractionProposal(source.id), "extraction");
    const evidence = input.retrievedEvidence ?? [];
    authorInputs.push({ retrievedEvidence: evidence });
    const cited = evidence.find(({ text }) => text === factText) ?? evidence[0];
    if (cited === undefined) throw new Error("The author received no evidence.");
    return localCompletion(authorProposal(cited.id), "author");
  });
  const driver = createTestApplicationDriver({
    applicationPlan: false,
    providerClientFactories: {
      local: (endpoint) => ({
        ...(endpoint === undefined ? {} : { endpoint }),
        fetch: transport as unknown as typeof fetch,
      }),
    },
  });
  await driver.initialize(
    {
      root,
      jobDescription: "job.md",
      sources: "evidence",
      authorCompany: "local",
      authorModel: "author-model",
      criticCompany: "local",
      criticModel: "critic-model",
      localEndpoint: "http://127.0.0.1:8080/v1",
    },
    silent,
  );
  await driver.configureKnowledgeSelection(
    {
      root,
      entries: [{ storeRoot, storeId: "profile-store", knowledgeBaseId: "profile-ckb" }],
    },
    silent,
  );
  // Pinned facts join ranked retrieval; full-source evidence (the default) sends chunks only.
  await writeWorkspaceEvidenceMode(root, "retrieval");
  const derived = await driver.deriveCanonicalCandidateProfile({
    root,
    profileId: "profile-1",
    allowProviderData: true,
    createdAt: "2026-10-10T08:01:00.000Z",
  });
  let version = derived.profile.version;
  if (derived.profile.issues.length > 0) {
    version = (
      await driver.editCanonicalCandidateProfile({
        root,
        profileId: "profile-1",
        expectedVersion: version,
        patch: { issues: [] },
        updatedAt: "2026-10-10T08:02:00.000Z",
      })
    ).profile.version;
  }
  const reviewed = await driver.reviewCanonicalCandidateProfile({
    root,
    profileId: "profile-1",
    expectedVersion: version,
    reviewedAt: "2026-10-10T08:03:00.000Z",
  });
  return { root, driver, reviewed, authorInputs };
}

/** The job's requirements as the person reviewed them. */
async function reviewedBrief(
  root: string,
  driver: Awaited<ReturnType<typeof profileWorkspace>>["driver"],
) {
  const { brief } = await driver.createOpportunity({
    root,
    sources: [
      {
        id: "posting",
        kind: "pasted-content",
        classification: "job-posting",
        content: "Build TypeScript local-first tools with deterministic testing.",
      },
    ],
  });
  const edited = await driver.editOpportunity({
    root,
    briefId: brief.id,
    expectedVersion: brief.version,
    patch: {
      role: { value: "Tools engineer", sourceIds: ["posting"] },
      requirements: [
        {
          id: "testing",
          text: "Deterministic testing",
          priority: "critical",
          sourceIds: ["posting"],
        },
      ],
    },
  });
  const reviewed = await driver.reviewOpportunity({
    root,
    briefId: brief.id,
    expectedVersion: edited.brief.version,
  });
  return reviewed.brief;
}

/** The author sees short evidence aliases, so a fact item is told apart by its fact-plus-quote text. */
function factItems(input: AuthorInput | undefined): readonly ScoredEvidenceChunk[] {
  return (input?.retrievedEvidence ?? []).filter(({ text }) => text === factText);
}

describe("runs with a pinned reviewed profile", () => {
  it("lead with fact items the author can cite, on start and on resume", async () => {
    const { root, driver, reviewed, authorInputs } = await profileWorkspace();
    try {
      const candidateProfile = { profileId: "profile-1", version: reviewed.profile.version };
      const started = await driver.start(
        { root, allowProviderData: true, candidateProfile },
        silent,
      );

      expect(started.state).toBe("awaiting-approval");
      const [fact] = factItems(authorInputs[0]);
      expect(fact).toMatchObject({
        lineStart: 3,
        lineEnd: 3,
        text: factText,
      });
      expect(authorInputs[0]?.retrievedEvidence[0]?.id).toBe(fact?.id);
      if (started.artifact === null) throw new Error("The run produced no artifact.");
      const storage = openTestHistory(root);
      try {
        const artifact = await storage.getArtifactVersion(started.artifact.id);
        const serialized = JSON.stringify(artifact);
        // The fact item resolves to its source version, quote locator and excerpt.
        expect(serialized).toContain('"locator":"line:3-3"');
        expect(serialized).toContain(JSON.stringify(factText));

        // The author step records the fact it was sent and the profile's fact total.
        const authorInput = (await storage.listAuditEvents(reviewed.workspaceId)).find(
          ({ eventType }) => eventType === "run.author-input",
        );
        expect(parseRunAuthorInputPayload(authorInput?.payload)).toMatchObject({
          round: 1,
          sentFactCount: 1,
          knowledgeFactCount: 1,
        });
      } finally {
        await storage.close();
      }

      const begun = await driver.begin(
        { root, allowProviderData: false, candidateProfile },
        silent,
      );
      const before = authorInputs.length;
      await driver.resume({ root, runId: begun.runId, allowProviderData: true }, silent);
      expect(authorInputs.length).toBeGreaterThan(before);
      expect(factItems(authorInputs[before]).map(({ id }) => id)).toEqual([fact?.id]);
      expect(authorInputs[before]?.retrievedEvidence[0]?.id).toBe(fact?.id);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it.each(["retrieval", "full-source"] as const)(
    "keep a held-back fact and its source text from the author (%s)",
    async (mode) => {
      const { root, driver, reviewed, authorInputs } = await profileWorkspace();
      try {
        await writeWorkspaceEvidenceMode(root, mode);
        const candidateProfile = { profileId: "profile-1", version: reviewed.profile.version };
        // Sent while the fact may be used in a CV.
        await driver.start({ root, allowProviderData: true, candidateProfile }, silent);
        const sentBefore = JSON.stringify(authorInputs);
        expect(sentBefore).toContain(evidenceLine);

        await changeFactUsage(root, { kind: "section", category: "skill", level: "never-say" });
        const before = authorInputs.length;
        const begun = await driver.begin(
          { root, allowProviderData: false, candidateProfile },
          silent,
        );
        await driver.resume({ root, runId: begun.runId, allowProviderData: true }, silent);

        const sent = authorInputs.slice(before);
        expect(sent.length).toBeGreaterThan(0);
        // Neither the fact item nor the chunk it was quoted from reaches the author.
        expect(JSON.stringify(sent)).not.toContain(evidenceLine);
        expect(sent.flatMap(factItems)).toEqual([]);
        // The rest of the source still does.
        expect(JSON.stringify(sent)).toContain("Maintained deterministic testing suites");
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );

  it("keep the profile when documents were added since its review", async () => {
    const { root, driver, reviewed, authorInputs } = await profileWorkspace();
    try {
      const newer = join(root, "newer.md");
      await writeFile(newer, "Mentored two engineers on deterministic testing.\n", "utf8");
      const ids = ["newer-source", "newer-version"];
      await createTestKnowledge({
        generateId: () => ids.shift() ?? "unexpected-id",
      }).importKnowledgeSourceFile({
        storeRoot: join(root, "candidate-store"),
        knowledgeBaseId: "profile-ckb",
        sourcePath: newer,
      });
      expect(await driver.getRunStartProfileState?.({ root })).toEqual({
        profileId: "profile-1",
        version: reviewed.profile.version,
        used: true,
        newSourceCount: 1,
        changedSourceCount: 0,
        removedSourceCount: 0,
      });

      await driver.start(
        {
          root,
          allowProviderData: true,
          candidateProfile: { profileId: "profile-1", version: reviewed.profile.version },
        },
        silent,
      );
      // The profile's facts still lead, and the new document is read too.
      expect(factItems(authorInputs[0])).toHaveLength(1);
      expect(JSON.stringify(authorInputs[0])).toContain("Mentored two engineers");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it.each(["retrieval", "full-source"] as const)(
    "keep a held-back fact from the author when the documents changed since the profile (%s)",
    async (mode) => {
      const { root, driver, authorInputs } = await profileWorkspace();
      try {
        await writeWorkspaceEvidenceMode(root, mode);
        await changeFactUsage(root, { kind: "section", category: "skill", level: "never-say" });
        // A newer file repeats the held-back words on two lines, and no fact cites it yet.
        const newer = join(root, "newer.md");
        await writeFile(
          newer,
          "Ada Lovelace\n\nBuilt local-first  TypeScript tools with\ndeterministic testing.\n\nMentored two engineers on testing.\n",
          "utf8",
        );
        const ids = ["newer-source", "newer-version"];
        await createTestKnowledge({
          generateId: () => ids.shift() ?? "unexpected-id",
        }).importKnowledgeSourceFile({
          storeRoot: join(root, "candidate-store"),
          knowledgeBaseId: "profile-ckb",
          sourcePath: newer,
        });

        // Started without a profile, and resumed.
        const begun = await driver.begin({ root, allowProviderData: false }, silent);
        await driver.resume({ root, runId: begun.runId, allowProviderData: true }, silent);

        const sent = JSON.stringify(authorInputs);
        expect(authorInputs.length).toBeGreaterThan(0);
        expect(sent).not.toMatch(/built local-first/iu);
        expect(sent).toContain("Maintained deterministic testing suites");
        expect(sent).toContain("Mentored two engineers");
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );

  it("keep a held-back fact out of the material the candidate's assistant writes from (#4385)", async () => {
    const { root, driver, reviewed } = await profileWorkspace();
    try {
      await writeWorkspaceEvidenceMode(root, "full-source");
      const brief = await reviewedBrief(root, driver);
      const read = async () => {
        const material = await driver.readCvWritingMaterial?.({
          root,
          applicationId: "default",
          opportunityBrief: { briefId: brief.id, version: brief.version },
          candidateProfile: { profileId: "profile-1", version: reviewed.profile.version },
        });
        if (material === undefined) throw new Error("The driver hands over no material.");
        return material;
      };
      const before = await read();
      expect(JSON.stringify(before)).toContain(evidenceLine);

      await changeFactUsage(root, { kind: "section", category: "skill", level: "never-say" });
      const after = await read();
      expect(JSON.stringify(after)).not.toContain(evidenceLine);
      expect(JSON.stringify(after)).toContain("Maintained deterministic testing suites");
      expect(after.id).not.toBe(before.id);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("review a CV the candidate's assistant wrote, and write none (#4385)", async () => {
    const { root, driver, authorInputs } = await profileWorkspace();
    try {
      await writeWorkspaceEvidenceMode(root, "full-source");
      const brief = await reviewedBrief(root, driver);
      const opportunityBrief = { briefId: brief.id, version: brief.version };
      const material = await driver.readCvWritingMaterial?.({
        root,
        applicationId: "default",
        opportunityBrief,
      });
      const source = material?.evidence.find(({ text }) => text.includes("Maintained"))?.id ?? "";
      const text = "Maintained deterministic testing suites for local-first tools.";
      const begun = await driver.begin(
        {
          root,
          allowProviderData: false,
          opportunityBrief,
          submittedCv: {
            sections: [
              {
                title: "Experience",
                kind: "experience",
                lines: [{ type: "bullet", text, sources: [source] }],
              },
            ],
          },
        },
        silent,
      );
      const run = await driver.resume(
        { root, runId: begun.runId, allowProviderData: true },
        silent,
      );

      expect(authorInputs).toEqual([]);
      expect(run.state).toBe("awaiting-approval");
      expect(run.round).toBe(1);
      const storage = openTestHistory(root);
      try {
        const artifact = await storage.getArtifactVersion(run.artifact?.id ?? "");
        expect(JSON.stringify(artifact)).toContain(text);
      } finally {
        await storage.close();
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("keep the usage levels a run started with when a level changes while it waits", async () => {
    const { root, driver, reviewed, authorInputs } = await profileWorkspace();
    try {
      const candidateProfile = { profileId: "profile-1", version: reviewed.profile.version };
      const started = await driver.start(
        { root, allowProviderData: true, candidateProfile },
        silent,
      );
      expect(JSON.stringify(authorInputs)).toContain(evidenceLine);

      // Held back while the run waits: the run in progress keeps the levels it started with.
      await changeFactUsage(root, { kind: "section", category: "skill", level: "never-say" });
      const before = authorInputs.length;
      await driver.lifecycle({ root, runId: started.runId, action: "revision" }, silent);
      await driver.resume({ root, runId: started.runId, allowProviderData: true }, silent);
      const revised = authorInputs.slice(before);
      expect(revised.length).toBeGreaterThan(0);
      expect(JSON.stringify(revised)).toContain(evidenceLine);

      // The next run starts with the new level.
      const next = authorInputs.length;
      await driver.start({ root, allowProviderData: true, candidateProfile }, silent);
      expect(JSON.stringify(authorInputs.slice(next))).not.toContain(evidenceLine);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("leave a run without a profile on chunk evidence only", async () => {
    const { root, driver, authorInputs } = await profileWorkspace();
    try {
      await driver.start({ root, allowProviderData: true }, silent);

      expect(authorInputs[0]?.retrievedEvidence.length).toBeGreaterThan(0);
      expect(factItems(authorInputs[0])).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("keeps the facts when reserved evidence fills the chunk limit", async () => {
    const { root, reviewed } = await profileWorkspace();
    try {
      const version = {
        storeId: "profile-store",
        knowledgeBaseId: "profile-ckb",
        sourceId: "profile-source",
        versionId: "profile-version",
      } as CandidateKnowledgeRetrievalSourceVersionReference;
      // A long career: contact, priority and one chronology chunk per role take all 20 slots,
      // and the chunk retrieval cannot fit them under a smaller limit.
      const reservedIds = Array.from({ length: 20 }, (_, index) => `reserved-${index}`);
      const queryEvidence = vi.fn(async (_text: string, options?: { limit?: number }) => {
        const limit = options?.limit ?? 20;
        if (limit < reservedIds.length) {
          throw new Error("Chronology evidence could not fit within the provider retrieval limit.");
        }
        return [
          ...reservedIds.map((id) => chunk(id, `Role ${id}`)),
          ...Array.from({ length: limit - reservedIds.length }, (_, index) =>
            chunk(`ranked-${index}`, `Ranked excerpt ${index}`),
          ),
        ];
      });
      const runtime = {
        ...fakeRuntime(queryEvidence),
        reservedEvidenceIds: (_text: string, limit = 20) =>
          limit >= reservedIds.length ? new Set(reservedIds) : new Set(),
        loadPinnedSourceChunks: async () => [
          {
            chunkId: "source-chunk",
            ordinal: 0,
            lineStart: 3,
            lineEnd: 3,
            text: evidenceLine,
            metadata: { provenance: version },
          },
        ],
      } as unknown as Runtime;
      const retrieval = await withPinnedProfileFacts(runtime, {
        storage: { getCanonicalCandidateProfile: async () => reviewed, ...traceStorage },
        workspaceId: reviewed.workspaceId,
        context: {
          ...context,
          candidateProfileReference: {
            profileId: reviewed.profile.id,
            version: reviewed.profile.version,
            checksum: reviewed.checksum,
          },
          evidenceManifest: [{ id: candidateKnowledgeEvidenceSourceId(version) }],
        } as unknown as ContextSnapshot,
      });

      const selected = await retrieval.port.queryEvidence("TypeScript testing", { limit: 20 });

      const ids = selected.map(({ id }) => id);
      expect(ids.filter((id) => id.startsWith(profileFactEvidenceIdPrefix))).toHaveLength(1);
      expect(ids).toEqual(expect.arrayContaining(reservedIds));
      expect(selected).toHaveLength(21);
      // The chunks are queried exactly as a run without a profile queries them.
      expect(queryEvidence).toHaveBeenCalledWith("TypeScript testing", { limit: 20 });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

type Runtime = NonNullable<ReturnType<typeof candidateKnowledgeRuntimeRetrieval>>;

function chunk(id: string, text: string): ScoredEvidenceChunk {
  return {
    id,
    workspaceId: "workspace-1",
    sourceId: "ckb-source-unused",
    ordinal: 0,
    lineStart: 1,
    lineEnd: 1,
    checksum: "c".repeat(64),
    text,
    rank: -1,
  };
}

function fakeRuntime(queryEvidence: Runtime["port"]["queryEvidence"]): Runtime {
  return {
    port: { queryEvidence },
    inspect: async () => {
      throw new Error("not used");
    },
    reservedEvidenceIds: () => new Set(),
    loadPinnedSourceChunks: async () => [],
    evidenceModeDecision: async () => ({ effectiveMode: "retrieval" }),
  } as unknown as Runtime;
}

const reference = { profileId: "profile-1", version: 3, checksum: "a".repeat(64) };
const traceStorage = {
  candidateKnowledgeRetrievalOriginTrace: { appendRetrievalOriginTrace: vi.fn() },
};
const context = {
  candidateProfileReference: reference,
  evidenceManifest: [],
} as unknown as ContextSnapshot;

describe("withPinnedProfileFacts", () => {
  it("returns the runtime unchanged when the context pins no profile", async () => {
    const runtime = fakeRuntime(async () => []);
    const storage = { getCanonicalCandidateProfile: vi.fn() };

    await expect(
      withPinnedProfileFacts(runtime, {
        storage,
        workspaceId: "workspace-1",
        context: { evidenceManifest: [] } as unknown as ContextSnapshot,
      }),
    ).resolves.toBe(runtime);
    expect(storage.getCanonicalCandidateProfile).not.toHaveBeenCalled();
  });

  it("fails visibly when the pinned version is missing or its checksum differs", async () => {
    const { root, reviewed } = await profileWorkspace();
    try {
      const runtime = fakeRuntime(async () => []);
      const pinned = {
        ...context,
        candidateProfileReference: {
          profileId: reviewed.profile.id,
          version: reviewed.profile.version,
          checksum: reviewed.checksum,
        },
      } as ContextSnapshot;
      const request = (record: unknown, pinnedContext: ContextSnapshot = pinned) =>
        withPinnedProfileFacts(runtime, {
          storage: { getCanonicalCandidateProfile: async () => record as never, ...traceStorage },
          workspaceId: reviewed.workspaceId,
          context: pinnedContext,
        });

      await expect(request(reviewed)).resolves.not.toBe(runtime);
      await expect(request(undefined)).rejects.toThrow(runCandidateProfileUnavailableMessage);
      await expect(request(reviewed, context)).rejects.toBeInstanceOf(CliUserError);
      // A stored record whose content no longer matches its own checksum.
      await expect(
        request({ ...reviewed, profile: { ...reviewed.profile, reviewedAt: undefined } }),
      ).rejects.toThrow(runCandidateProfileUnavailableMessage);
      // A history without origin traces, as the hosted one, still pins the profile's facts.
      await expect(
        withPinnedProfileFacts(runtime, {
          storage: { getCanonicalCandidateProfile: async () => reviewed },
          workspaceId: reviewed.workspaceId,
          context: pinned,
        }),
      ).resolves.not.toBe(runtime);
      await expect(
        withPinnedProfileFacts(runtime, {
          storage: {},
          workspaceId: reviewed.workspaceId,
          context: pinned,
        }),
      ).rejects.toThrow(runCandidateProfileUnavailableMessage);

      const full = vi.fn(async () => [chunk("chunk-1", "Built TypeScript tools")]);
      const fullSource = await withPinnedProfileFacts(
        {
          ...fakeRuntime(full),
          evidenceModeDecision: async () => ({ effectiveMode: "full-source" }),
        } as unknown as Runtime,
        {
          storage: { getCanonicalCandidateProfile: async () => reviewed, ...traceStorage },
          workspaceId: reviewed.workspaceId,
          context: pinned,
        },
      );
      // A full-source run already sends every eligible chunk, so its evidence is unchanged.
      await expect(fullSource.port.queryEvidence("TypeScript", { limit: 20 })).resolves.toEqual([
        chunk("chunk-1", "Built TypeScript tools"),
      ]);
      expect(full).toHaveBeenCalledWith("TypeScript", { limit: 20 });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
