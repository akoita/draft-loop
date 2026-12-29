import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CandidateKnowledgeSelectionSnapshot } from "@draft-loop/domain";
import {
  canonicalCandidateProfileFactCategories,
  createCandidateKnowledgeSelectionSnapshot,
} from "@draft-loop/domain";
import type { CanonicalCandidateProfileExtractionProposal } from "@draft-loop/schemas";
import type { WorkspaceRecord } from "@draft-loop/storage";
import type { CandidateKnowledgeRunStore } from "@draft-loop/storage/run-knowledge-store";
import { describe, expect, it, vi } from "vitest";

import {
  canonicalCandidateProfileDerivationApprovalErrorMessage,
  canonicalCandidateProfileDerivationErrorMessage,
  canonicalCandidateProfileSelectionStaleErrorMessage,
  createCanonicalCandidateProfileDerivationService,
} from "./candidate-profile-derivation.js";
import { userFixableProfileDerivationMessage } from "./candidate-profile-derivation-messages.js";
import { createCanonicalCandidateProfilePersistenceService } from "./candidate-profile-persistence.js";
import { canonicalProfileTooMuchEvidenceMessage } from "./canonical-profile-extraction-batches.js";
import { createTestKnowledge, openTestHistory } from "./embedded-test-support.js";

const createdAt = "2026-08-28T08:00:00.000Z";
const checksum = "a".repeat(64);

function extractionProposal(
  sourceId: string,
  quote: string,
): CanonicalCandidateProfileExtractionProposal {
  return {
    schemaVersion: 1,
    facts: canonicalCandidateProfileFactCategories.map((category, index) => ({
      key: `fact-${index + 1}`,
      category,
      ...(category === "role" || category === "employer" || category === "date"
        ? { subjectKey: "employment-example" }
        : {}),
      field: `${category}-field`,
      value: quote,
      evidence: [{ sourceId, quote }],
    })),
    issues: [],
  };
}

function snapshot(versionId = "version-1"): CandidateKnowledgeSelectionSnapshot {
  return createCandidateKnowledgeSelectionSnapshot({
    capturedAt: createdAt,
    entries: [
      {
        storeId: "store-1",
        knowledgeBaseId: "knowledge-1",
        sources: [
          {
            sourceId: "source-1",
            versionId,
            lifecycleRevision: {
              knowledgeBaseState: "active",
              knowledgeBaseArchivedAt: null,
              versionId,
              version: versionId === "version-1" ? 1 : 2,
              createdAt,
              managed: true,
              originBoundAt: createdAt,
              observation: null,
              retirement: null,
              provenanceFetchedAt: null,
              directory: null,
            },
          },
        ],
      },
    ],
  });
}

describe("canonical candidate profile derivation", () => {
  it("derives and persists all profile categories from exact verified CKB bytes", async () => {
    const directory = await mkdtemp(join(tmpdir(), "draft-loop-profile-derivation-"));
    const storeRoot = join(directory, "knowledge-store");
    const sourcePath = join(directory, "career.md");
    const databasePath = join(directory, "workspace.db");
    const knowledgeService = createTestKnowledge({
      now: () => createdAt,
    });
    const storage = openTestHistory(databasePath);
    const workspace: WorkspaceRecord = {
      id: "workspace-1",
      state: "collecting",
      createdAt,
      updatedAt: createdAt,
    };
    const extract = vi.fn(async (request) => {
      const sourceId = request.sources[0]?.id;
      if (sourceId === undefined) throw new Error("missing source");
      return extractionProposal(sourceId, request.sources[0]?.text ?? "");
    });

    try {
      await writeFile(
        sourcePath,
        "# Career history\n\nCandidate-provided representative experience.",
        "utf8",
      );
      const initialized = await knowledgeService.initializeStore({
        storeRoot,
        displayName: "Career evidence",
      });
      const knowledgeBaseId = initialized.knowledgeBases[0]?.id;
      if (knowledgeBaseId === undefined) throw new Error("missing knowledge base");
      await knowledgeService.importKnowledgeSourceFile({
        storeRoot,
        knowledgeBaseId,
        sourcePath,
      });
      await storage.saveWorkspace(workspace);

      const service = createCanonicalCandidateProfileDerivationService({
        persistence: createCanonicalCandidateProfilePersistenceService(storage),
        extractor: { extract },
        knowledgeService,
        now: () => createdAt,
      });
      const saved = await service.deriveCanonicalCandidateProfile({
        workspaceId: workspace.id,
        profileId: "profile-1",
        selections: [{ storeRoot, knowledgeBaseId: ` ${knowledgeBaseId} ` }],
        allowProviderData: true,
      });
      const refreshed = await service.deriveCanonicalCandidateProfile({
        workspaceId: workspace.id,
        profileId: "profile-1",
        selections: [{ storeRoot, knowledgeBaseId: ` ${knowledgeBaseId} ` }],
        allowProviderData: true,
      });

      expect(saved.profile.facts.map((fact) => fact.category).sort()).toEqual(
        [...canonicalCandidateProfileFactCategories].sort(),
      );
      expect(saved.profile.issues).toEqual([]);
      expect(saved.profile.candidateKnowledgeSelection?.entries[0]).toMatchObject({
        storeId: initialized.store.id,
        knowledgeBaseId,
      });
      expect(
        saved.profile.facts.every(
          (fact) =>
            fact.provenance.length === 1 &&
            fact.provenance[0]?.kind === "candidate-provided" &&
            fact.provenance[0]?.sourceId ===
              saved.profile.candidateKnowledgeSelection?.entries[0]?.sources[0]?.sourceId,
        ),
      ).toBe(true);
      expect(refreshed.profile).toMatchObject({
        version: 2,
        parentVersion: 1,
        status: "draft",
        createdAt: saved.profile.createdAt,
      });
      expect(await storage.getLatestCanonicalCandidateProfile(workspace.id, "profile-1")).toEqual({
        workspaceId: refreshed.workspaceId,
        profile: refreshed.profile,
        checksum: refreshed.checksum,
      });
      expect(refreshed).toMatchObject({ reusedSourceCount: 0, extractedSourceCount: 1 });
      expect(JSON.stringify(saved)).not.toContain(sourcePath);
      expect(JSON.stringify(saved)).not.toContain(storeRoot);
      expect(JSON.stringify(extract.mock.calls)).not.toContain(sourcePath);
      expect(JSON.stringify(extract.mock.calls)).not.toContain(storeRoot);
      expect(extract).toHaveBeenCalledTimes(2);
    } finally {
      await storage.close();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("requires approval before reading local knowledge or invoking a provider", async () => {
    const createSnapshot = vi.fn(async () => snapshot());
    const openKnowledgeStore = vi.fn();
    const extract = vi.fn();
    const saveCanonicalCandidateProfile = vi.fn();
    const getLatestCanonicalCandidateProfile = vi.fn(async () => undefined);
    const service = createCanonicalCandidateProfileDerivationService({
      persistence: { getLatestCanonicalCandidateProfile, saveCanonicalCandidateProfile },
      extractor: { extract },
      knowledgeService: { createKnowledgeSelectionSnapshot: createSnapshot },
      openKnowledgeStore,
      now: () => createdAt,
    });

    await expect(
      service.deriveCanonicalCandidateProfile({
        workspaceId: "workspace-1",
        profileId: "profile-1",
        selections: [{ storeRoot: "/private/store", knowledgeBaseId: "knowledge-1" }],
        allowProviderData: false,
      }),
    ).rejects.toThrow(canonicalCandidateProfileDerivationApprovalErrorMessage);
    expect(createSnapshot).not.toHaveBeenCalled();
    expect(openKnowledgeStore).not.toHaveBeenCalled();
    expect(extract).not.toHaveBeenCalled();
    expect(saveCanonicalCandidateProfile).not.toHaveBeenCalled();
  });

  it("keeps the failure cause off the fixed message so local diagnostics can classify it", async () => {
    const storageFailure = new Error("private storage path /home/candidate/workspace.db");
    const service = createCanonicalCandidateProfileDerivationService({
      persistence: {
        getLatestCanonicalCandidateProfile: vi.fn(async () => undefined),
        saveCanonicalCandidateProfile: vi.fn(),
      },
      extractor: { extract: vi.fn() },
      knowledgeService: {
        createKnowledgeSelectionSnapshot: vi.fn(async () => {
          throw storageFailure;
        }),
      },
      openKnowledgeStore: vi.fn(),
      now: () => createdAt,
    });

    const failure = await service
      .deriveCanonicalCandidateProfile({
        workspaceId: "workspace-1",
        profileId: "profile-1",
        selections: [{ storeRoot: "/private/store", knowledgeBaseId: "knowledge-1" }],
        allowProviderData: true,
      })
      .then(
        () => undefined,
        (error: unknown) => error,
      );

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(canonicalCandidateProfileDerivationErrorMessage);
    expect((failure as Error).cause).toBe(storageFailure);
  });

  it("rejects path-bearing snapshot identities before reading or persistence", async () => {
    const selected = snapshot();
    const selectedEntry = selected.entries[0];
    if (selectedEntry === undefined) throw new Error("missing selected entry");
    const unsafeSnapshot = {
      ...selected,
      entries: [{ ...selectedEntry, storeId: "/private/store" }],
    } as unknown as CandidateKnowledgeSelectionSnapshot;
    const openKnowledgeStore = vi.fn();
    const extract = vi.fn();
    const saveCanonicalCandidateProfile = vi.fn();
    const service = createCanonicalCandidateProfileDerivationService({
      persistence: {
        getLatestCanonicalCandidateProfile: vi.fn(async () => undefined),
        saveCanonicalCandidateProfile,
      },
      extractor: { extract },
      knowledgeService: {
        createKnowledgeSelectionSnapshot: vi.fn(async () => unsafeSnapshot),
      },
      openKnowledgeStore,
      now: () => createdAt,
    });

    await expect(
      service.deriveCanonicalCandidateProfile({
        workspaceId: "workspace-1",
        profileId: "profile-1",
        selections: [{ storeRoot: "/private/store", knowledgeBaseId: "knowledge-1" }],
        allowProviderData: true,
      }),
    ).rejects.toThrow(canonicalCandidateProfileDerivationErrorMessage);
    expect(openKnowledgeStore).not.toHaveBeenCalled();
    expect(extract).not.toHaveBeenCalled();
    expect(saveCanonicalCandidateProfile).not.toHaveBeenCalled();
  });

  it("fails closed when lifecycle state changes between verified reads and extraction", async () => {
    const initial = snapshot();
    const changed = snapshot("version-2");
    const createKnowledgeSelectionSnapshot = vi
      .fn()
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce(changed);
    const close = vi.fn(async () => undefined);
    const handle = {
      descriptor: { schemaVersion: 1, id: "store-1", createdAt },
      getCandidateKnowledgeSourceSensitivityRules: vi.fn(async () => undefined),
      listCandidateKnowledgeSourceEvidenceKindOverrides: async () => [],
      getCandidateKnowledgeSource: async () => undefined,
      readManagedCandidateKnowledgeSourceVersion: vi.fn(async () => ({
        metadata: {
          knowledgeBaseId: "knowledge-1",
          kind: "file",
          id: "version-1",
          sourceId: "source-1",
          version: 1,
          parentVersionId: null,
          mediaType: "text/markdown",
          checksum: createHashForText("Candidate history"),
          sizeBytes: Buffer.byteLength("Candidate history"),
          createdAt,
        },
        bytes: new TextEncoder().encode("Candidate history"),
      })),
      close,
    } as unknown as CandidateKnowledgeRunStore;
    const extract = vi.fn(async (request) =>
      extractionProposal(request.sources[0]?.id ?? "none", request.sources[0]?.text ?? ""),
    );
    const saveCanonicalCandidateProfile = vi.fn();
    const getLatestCanonicalCandidateProfile = vi.fn(async () => undefined);
    const service = createCanonicalCandidateProfileDerivationService({
      persistence: { getLatestCanonicalCandidateProfile, saveCanonicalCandidateProfile },
      extractor: { extract },
      knowledgeService: { createKnowledgeSelectionSnapshot },
      openKnowledgeStore: async () => handle,
      now: () => createdAt,
    });

    await expect(
      service.deriveCanonicalCandidateProfile({
        workspaceId: "workspace-1",
        profileId: "profile-1",
        selections: [{ storeRoot: "/private/store", knowledgeBaseId: "knowledge-1" }],
        allowProviderData: true,
      }),
    ).rejects.toThrow(canonicalCandidateProfileSelectionStaleErrorMessage);
    expect(close).toHaveBeenCalledOnce();
    expect(extract).not.toHaveBeenCalled();
    expect(saveCanonicalCandidateProfile).not.toHaveBeenCalled();
  });

  it("discards extracted facts when lifecycle state changes before persistence", async () => {
    const initial = snapshot();
    const changed = snapshot("version-2");
    const createKnowledgeSelectionSnapshot = vi
      .fn()
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce(changed);
    const content = "Candidate history";
    const handle = {
      descriptor: { schemaVersion: 1, id: "store-1", createdAt },
      getCandidateKnowledgeSourceSensitivityRules: vi.fn(async () => undefined),
      listCandidateKnowledgeSourceEvidenceKindOverrides: async () => [],
      getCandidateKnowledgeSource: async () => undefined,
      readManagedCandidateKnowledgeSourceVersion: vi.fn(async () => ({
        metadata: {
          knowledgeBaseId: "knowledge-1",
          kind: "file",
          id: "version-1",
          sourceId: "source-1",
          version: 1,
          parentVersionId: null,
          mediaType: "text/markdown",
          checksum: createHashForText(content),
          sizeBytes: Buffer.byteLength(content),
          createdAt,
        },
        bytes: new TextEncoder().encode(content),
      })),
      close: vi.fn(async () => undefined),
    } as unknown as CandidateKnowledgeRunStore;
    const extract = vi.fn(async (request) =>
      extractionProposal(request.sources[0]?.id ?? "none", request.sources[0]?.text ?? ""),
    );
    const saveCanonicalCandidateProfile = vi.fn();
    const getLatestCanonicalCandidateProfile = vi.fn(async () => undefined);
    const service = createCanonicalCandidateProfileDerivationService({
      persistence: { getLatestCanonicalCandidateProfile, saveCanonicalCandidateProfile },
      extractor: { extract },
      knowledgeService: { createKnowledgeSelectionSnapshot },
      openKnowledgeStore: async () => handle,
      now: () => createdAt,
    });

    await expect(
      service.deriveCanonicalCandidateProfile({
        workspaceId: "workspace-1",
        profileId: "profile-1",
        selections: [{ storeRoot: "/private/store", knowledgeBaseId: "knowledge-1" }],
        allowProviderData: true,
      }),
    ).rejects.toThrow(canonicalCandidateProfileSelectionStaleErrorMessage);
    expect(extract).toHaveBeenCalledOnce();
    expect(saveCanonicalCandidateProfile).not.toHaveBeenCalled();
  });

  it("persists a path-free blocking omission when selected bytes cannot be normalized", async () => {
    const selected = snapshot();
    const createKnowledgeSelectionSnapshot = vi.fn(async () => selected);
    const close = vi.fn(async () => undefined);
    const handle = {
      descriptor: { schemaVersion: 1, id: "store-1", createdAt },
      getCandidateKnowledgeSourceSensitivityRules: vi.fn(async () => undefined),
      listCandidateKnowledgeSourceEvidenceKindOverrides: async () => [],
      getCandidateKnowledgeSource: async () => undefined,
      readManagedCandidateKnowledgeSourceVersion: vi.fn(async () => ({
        metadata: {
          knowledgeBaseId: "knowledge-1",
          kind: "file",
          id: "version-1",
          sourceId: "source-1",
          version: 1,
          parentVersionId: null,
          mediaType: "application/pdf",
          checksum,
          sizeBytes: 4,
          createdAt,
        },
        bytes: new Uint8Array([0, 1, 2, 3]),
      })),
      close,
    } as unknown as CandidateKnowledgeRunStore;
    const extract = vi.fn();
    const saveCanonicalCandidateProfile = vi.fn(async (workspaceId, profile) => ({
      workspaceId,
      profile,
      checksum,
    }));
    const getLatestCanonicalCandidateProfile = vi.fn(async () => undefined);
    const service = createCanonicalCandidateProfileDerivationService({
      persistence: { getLatestCanonicalCandidateProfile, saveCanonicalCandidateProfile },
      extractor: { extract },
      knowledgeService: { createKnowledgeSelectionSnapshot },
      openKnowledgeStore: async () => handle,
      now: () => createdAt,
    });

    const saved = await service.deriveCanonicalCandidateProfile({
      workspaceId: "workspace-1",
      profileId: "profile-1",
      selections: [{ storeRoot: "/private/store", knowledgeBaseId: "knowledge-1" }],
      allowProviderData: true,
    });

    expect(saved.profile.facts).toEqual([]);
    expect(saved.profile.issues).toHaveLength(1);
    expect(saved.profile.issues[0]).toMatchObject({
      code: "omission",
      severity: "error",
      message: genericNormalizationMessage,
    });
    expect(saved.profile.issues[0]?.sourceRefs[0]).toMatchObject({
      sourceId: "source-1",
      versionId: "version-1",
      kind: "candidate-provided",
    });
    expect(JSON.stringify(saved)).not.toContain("/private/store");
    expect(extract).not.toHaveBeenCalled();
  });

  it("records a size-specific issue when a selected source exceeds the derivation limit", async () => {
    const { saved, extract } = await deriveFromSources([
      { sourceId: "source-large", content: oversizedMarkdown() },
    ]);

    expect(saved.profile.facts).toEqual([]);
    expect(saved.profile.issues).toHaveLength(1);
    expect(saved.profile.issues[0]).toMatchObject({
      code: "omission",
      severity: "error",
      status: "open",
      message: tooLargeMessage,
      factIds: [],
    });
    expect(saved.profile.issues[0]?.id).toMatch(/^profile-issue-[0-9a-f]{32}$/u);
    expect(saved.profile.issues[0]?.sourceRefs).toEqual([
      expect.objectContaining({ sourceId: "source-large", versionId: "version-source-large" }),
    ]);
    expect(saved.profile.issues.map((issue) => issue.message)).not.toContain(
      genericNormalizationMessage,
    );
    expect(JSON.stringify(saved)).not.toContain("/private/store");
    expect(extract).not.toHaveBeenCalled();
  });

  it("sends a single 200,000-character source to extraction without a size issue", async () => {
    const content = largeMarkdown();
    expect(content.length).toBeGreaterThan(190_000);
    expect(content.length).toBeLessThan(210_000);
    const { saved, extract } = await deriveFromSources([{ sourceId: "source-large", content }], {
      schemaVersion: 1,
      facts: [],
      issues: [],
    });

    expect(saved.profile.issues.map((issue) => issue.message)).not.toContain(tooLargeMessage);
    expect(saved.profile.issues.every((issue) => issue.sourceRefs.length === 0)).toBe(true);
    expect(extract).toHaveBeenCalledTimes(1);
    const request = extract.mock.calls[0]?.[0] as { sources: { text: string }[] };
    expect(request.sources).toHaveLength(1);
    expect(request.sources[0]?.text.length).toBeGreaterThan(190_000);
  });

  const small = (index: number) => ({
    sourceId: `source-small-${index}`,
    content: `# Notes ${index}\n\nRepresentative experience.`,
  });

  it("sends a source above 128 KiB among more than four sources, to be windowed (#2729)", async () => {
    const { saved, extract } = await deriveFromSources(
      [
        { sourceId: "source-large", content: largeMarkdown() },
        small(1),
        small(2),
        small(3),
        small(4),
      ],
      { schemaVersion: 1, facts: [], issues: [] },
    );

    expect(
      saved.profile.issues.filter((issue) =>
        issue.message.includes("too large to extract in bounded windows"),
      ),
    ).toEqual([]);
    const request = extract.mock.calls[0]?.[0] as { sources: { id: string }[] };
    expect(request.sources).toHaveLength(5);
  });

  const large = (index: number) => ({
    sourceId: `source-large-${index}`,
    content: `# Career ${index}\n\n${largeMarkdown()}`,
  });
  const sentSources = (extract: { readonly mock: { readonly calls: readonly unknown[][] } }) =>
    extract.mock.calls.map(([request]) =>
      (request as { sources: { id: string; text: string }[] }).sources.map(
        ({ text }) => /^# (?:Career|Notes) \d/u.exec(text)?.[0],
      ),
    );

  it("reads every large source in several operations when one cannot hold them all", async () => {
    // Five 200,000-character sources need more calls and characters than one operation allows.
    const { saved, extract } = await deriveFromSources(
      [large(1), large(2), large(3), large(4), large(5), small(1)],
      { schemaVersion: 1, facts: [], issues: [] },
    );

    const sent = sentSources(extract);
    expect(sent).toHaveLength(3);
    expect(sent.flat().sort()).toEqual([
      "# Career 1",
      "# Career 2",
      "# Career 3",
      "# Career 4",
      "# Career 5",
      "# Notes 1",
    ]);
    expect(saved.extractedSourceCount).toBe(6);
    expect(saved.profile.issues.filter((issue) => issue.severity === "error")).toEqual([]);
  });

  it("keeps an operation's sources marked for another read when only that one fails", async () => {
    let calls = 0;
    const { saved } = await deriveFromSources([large(1), large(2), large(3)], () => {
      calls += 1;
      if (calls === 2) throw new Error("provider unavailable");
      return { schemaVersion: 1, facts: [], issues: [] };
    });

    const failed = saved.profile.issues.filter((issue) => issue.severity === "error");
    expect(calls).toBe(2);
    expect(failed.flatMap((issue) => issue.sourceRefs.map(({ sourceId }) => sourceId))).toEqual([
      "source-large-3",
    ]);
  });

  it("refuses more evidence than one update may read, before any call", async () => {
    await expect(
      deriveFromSources([1, 2, 3, 4, 5, 6, 7].map(large), () => {
        throw new Error("no call expected");
      }),
    ).rejects.toThrow(canonicalProfileTooMuchEvidenceMessage);
    expect(
      userFixableProfileDerivationMessage(new Error(canonicalProfileTooMuchEvidenceMessage)),
    ).toBe(canonicalProfileTooMuchEvidenceMessage);
  });

  it("keeps an unchanged large source out of the request when other sources join it (#2729)", async () => {
    const identity = {
      company: "anthropic" as const,
      modelId: "scripted-model",
      promptTemplateVersion: "scripted-v1",
    };
    const largeSource = { sourceId: "source-large", content: largeMarkdown() };
    const first = await deriveFromSources(
      [largeSource],
      { schemaVersion: 1, facts: [], issues: [] },
      { identity },
    );
    const second = await deriveFromSources(
      [largeSource, small(1), small(2), small(3), small(4), small(5)],
      { schemaVersion: 1, facts: [], issues: [] },
      { identity, latest: first.saved },
    );

    expect(second.saved).toMatchObject({ reusedSourceCount: 1, extractedSourceCount: 5 });
    expect(
      second.saved.profile.issues.filter((issue) =>
        issue.message.includes("too large to extract in bounded windows"),
      ),
    ).toEqual([]);
    const request = second.extract.mock.calls[0]?.[0] as { sources: { id: string }[] };
    expect(request.sources).toHaveLength(5);
    expect(
      second.saved.profile.extraction?.evidenceKinds?.map((entry) => entry.sourceId),
    ).toContain("source-large");
  });

  it("keeps the generic issue for a selected source that normalizes to empty text", async () => {
    const { saved, extract } = await deriveFromSources([
      { sourceId: "source-empty", content: emptyMarkdown() },
    ]);

    expect(saved.profile.issues).toHaveLength(1);
    expect(saved.profile.issues[0]).toMatchObject({
      code: "omission",
      severity: "error",
      message: genericNormalizationMessage,
    });
    expect(saved.profile.issues[0]?.sourceRefs).toEqual([
      expect.objectContaining({ sourceId: "source-empty" }),
    ]);
    expect(extract).not.toHaveBeenCalled();
  });

  it("records both issues with distinct ids when oversized and unnormalizable sources are selected", async () => {
    const { saved } = await deriveFromSources([
      { sourceId: "source-large", content: oversizedMarkdown() },
      { sourceId: "source-empty", content: emptyMarkdown() },
    ]);

    expect(saved.profile.issues).toHaveLength(2);
    const tooLarge = saved.profile.issues.find((issue) => issue.message === tooLargeMessage);
    const generic = saved.profile.issues.find(
      (issue) => issue.message === genericNormalizationMessage,
    );
    expect(tooLarge?.sourceRefs).toEqual([expect.objectContaining({ sourceId: "source-large" })]);
    expect(generic?.sourceRefs).toEqual([expect.objectContaining({ sourceId: "source-empty" })]);
    expect(tooLarge?.id).not.toEqual(generic?.id);

    const { saved: repeated } = await deriveFromSources([
      { sourceId: "source-large", content: oversizedMarkdown() },
      { sourceId: "source-empty", content: emptyMarkdown() },
    ]);
    expect(repeated.profile.issues.map((issue) => issue.id)).toEqual(
      saved.profile.issues.map((issue) => issue.id),
    );
  });
});

const genericNormalizationMessage =
  "Selected candidate knowledge could not be normalized; candidate review is required.";
const tooLargeMessage =
  "A selected source is longer than the 524,288-character limit for profile derivation. Split it into smaller files and derive again.";

function oversizedMarkdown(): string {
  return `# Career history\n\n${"Representative experience. ".repeat(20_000)}`;
}

function largeMarkdown(): string {
  return `# Career history\n\n${"Representative experience.\n".repeat(7_400)}`;
}

function emptyMarkdown(): string {
  return "   \n\n  ";
}

async function deriveFromSources(
  sources: readonly { readonly sourceId: string; readonly content: string }[],
  extractOutput?: unknown,
  // biome-ignore lint/suspicious/noExplicitAny: the scripted persistence and identity of one test
  earlier: { readonly identity?: any; readonly latest?: any } = {},
) {
  const selected = createCandidateKnowledgeSelectionSnapshot({
    capturedAt: createdAt,
    entries: [
      {
        storeId: "store-1",
        knowledgeBaseId: "knowledge-1",
        sources: sources.map(({ sourceId }) => {
          const versionId = `version-${sourceId}`;
          return {
            sourceId,
            versionId,
            lifecycleRevision: {
              knowledgeBaseState: "active" as const,
              knowledgeBaseArchivedAt: null,
              versionId,
              version: 1,
              createdAt,
              managed: true,
              originBoundAt: createdAt,
              observation: null,
              retirement: null,
              provenanceFetchedAt: null,
              directory: null,
            },
          };
        }),
      },
    ],
  });
  const createKnowledgeSelectionSnapshot = vi.fn(async () => selected);
  const handle = {
    descriptor: { schemaVersion: 1, id: "store-1", createdAt },
    getCandidateKnowledgeSourceSensitivityRules: vi.fn(async () => undefined),
    listCandidateKnowledgeSourceEvidenceKindOverrides: async () => [],
    getCandidateKnowledgeSource: async () => undefined,
    readManagedCandidateKnowledgeSourceVersion: vi.fn(
      async (_knowledgeBaseId: string, sourceId: string, versionId: string) => {
        const source = sources.find((candidate) => candidate.sourceId === sourceId);
        if (source === undefined) return undefined;
        const bytes = new TextEncoder().encode(source.content);
        return {
          metadata: {
            knowledgeBaseId: "knowledge-1",
            kind: "file",
            id: versionId,
            sourceId,
            version: 1,
            parentVersionId: null,
            mediaType: "text/markdown",
            checksum: createHash("sha256").update(bytes).digest("hex"),
            sizeBytes: bytes.byteLength,
            createdAt,
          },
          bytes,
        };
      },
    ),
    close: vi.fn(async () => undefined),
  } as unknown as CandidateKnowledgeRunStore;
  const extract = vi.fn(async (_request: unknown) =>
    typeof extractOutput === "function" ? extractOutput() : extractOutput,
  );
  const saveCanonicalCandidateProfile = vi.fn(async (workspaceId, profile) => ({
    workspaceId,
    profile,
    checksum,
  }));
  const service = createCanonicalCandidateProfileDerivationService({
    persistence: {
      getLatestCanonicalCandidateProfile: vi.fn(async () => earlier.latest),
      saveCanonicalCandidateProfile,
    },
    extractor: { extract },
    ...(earlier.identity === undefined ? {} : { extractionIdentity: earlier.identity }),
    knowledgeService: { createKnowledgeSelectionSnapshot },
    openKnowledgeStore: async () => handle,
    now: () => createdAt,
  });
  const saved = await service.deriveCanonicalCandidateProfile({
    workspaceId: "workspace-1",
    profileId: "profile-1",
    selections: [{ storeRoot: "/private/store", knowledgeBaseId: "knowledge-1" }],
    allowProviderData: true,
  });
  return { saved, extract };
}

function createHashForText(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}
