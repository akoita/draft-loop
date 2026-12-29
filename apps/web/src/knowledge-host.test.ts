import { ApiRequestError, type ApiSchemas } from "@draft-loop/client-core/api-client";
import { activateScreenLocale } from "@draft-loop/ui/i18n";
import { isKnowledgeOperationCancelled } from "@draft-loop/ui/knowledge-cancel";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHostCall } from "./host-call.js";
import { hostOver } from "./host-test-support.js";
import { createKnowledge, hostedKnowledgeStoreId, type PickFile } from "./knowledge-host.js";

const workspaceId = "record-a";
const storeId = hostedKnowledgeStoreId;

/** Fictional bases and sources; no real candidate material. */
const base = (id: string, displayName: string): ApiSchemas["KnowledgeBase"] => ({
  id,
  displayName,
  description: "",
  state: "active",
  createdAt: "2026-10-25T00:00:00.000Z",
  archivedAt: null,
});

const source = (id: string, versionId: string): ApiSchemas["KnowledgeSource"] => ({
  id,
  knowledgeBaseId: "kb-a",
  displayName: "example-cv.md",
  kind: "file",
  versionId,
  mediaType: "text/markdown",
  sizeBytes: 42,
  checksum: "b".repeat(64),
  createdAt: "2026-10-25T00:00:00.000Z",
});

const workspace = (knowledgeBaseIds: string[]) =>
  ({ id: workspaceId, knowledgeBaseIds }) as unknown as ApiSchemas["Workspace"];

function knowledgeOver(handlers: Parameters<typeof hostOver>[0], pickFile?: PickFile) {
  const { client, calls } = hostOver(handlers);
  const onRefusal = vi.fn();
  return {
    knowledge: createKnowledge(client, createHostCall({ onRefusal }), pickFile),
    calls,
    onRefusal,
  };
}

const markdown = (name: string, text = "# Example CV\n\nBuilt TypeScript services.\n") =>
  new File([text], name, { type: "text/markdown" });

describe("career evidence over HTTP", () => {
  it("lists only the bases the workspace owns, with its selection, in one store", async () => {
    const { knowledge, calls } = knowledgeOver({
      "GET /v1/workspaces/{workspaceId}": () => workspace(["kb-a", "kb-other"]),
      // The API lists by the record in sign-in mode, so another record's base never arrives.
      "GET /v1/knowledge-bases": () => ({ knowledgeBases: [base("kb-a", "Career evidence")] }),
    });

    const result = await knowledge.getCurrentCandidateKnowledge(workspaceId);

    expect(result).toEqual({
      store: {
        storeId,
        knowledgeBases: [
          {
            id: "kb-a",
            displayName: "Career evidence",
            description: "",
            state: "active",
            isDefault: false,
          },
        ],
      },
      selectedKnowledgeBaseIds: ["kb-a"],
    });
    expect(calls.find(({ operation }) => operation === "GET /v1/knowledge-bases")?.input).toEqual({
      query: { workspaceId },
    });
  });

  it("answers no store for a workspace without bases, so the first add creates one", async () => {
    const { knowledge, calls } = knowledgeOver({
      "GET /v1/workspaces/{workspaceId}": () => workspace([]),
      "GET /v1/knowledge-bases": () => ({ knowledgeBases: [] }),
      "POST /v1/knowledge-bases": () => base("kb-new", "Career evidence"),
    });

    const current = await knowledge.getCurrentCandidateKnowledge(workspaceId);
    const ensured = await knowledge.ensureDefaultCandidateKnowledgeBase(workspaceId);

    expect(current).toEqual({ store: null, selectedKnowledgeBaseIds: [] });
    expect(ensured).toEqual({
      storeId,
      knowledgeBaseId: "kb-new",
      displayName: "Career evidence",
      created: true,
    });
    expect(calls.at(-1)?.input).toEqual({
      body: { displayName: "Career evidence", workspaceId },
    });
  });

  it("reuses the selected base instead of creating another", async () => {
    const { knowledge, calls } = knowledgeOver({
      "GET /v1/workspaces/{workspaceId}": () => workspace(["kb-b"]),
      "GET /v1/knowledge-bases": () => ({
        knowledgeBases: [base("kb-a", "Career evidence"), base("kb-b", "Portfolio")],
      }),
    });

    const ensured = await knowledge.ensureDefaultCandidateKnowledgeBase(workspaceId);

    expect(ensured).toMatchObject({ knowledgeBaseId: "kb-b", created: false });
    expect(calls.some(({ operation }) => operation === "POST /v1/knowledge-bases")).toBe(false);
  });

  it("makes or reuses the base a person names, and adds a first source to the newest base", async () => {
    let owned = [
      { ...base("kb-old", "Career evidence"), createdAt: "2026-10-24T00:00:00.000Z" },
      { ...base("kb-portfolio", "Portfolio"), createdAt: "2026-10-25T00:00:00.000Z" },
    ];
    const { knowledge, calls } = knowledgeOver({
      "GET /v1/workspaces/{workspaceId}": () => workspace([]),
      "GET /v1/knowledge-bases": () => ({ knowledgeBases: owned }),
      "POST /v1/knowledge-bases": (input) => {
        const made = base("kb-notes", (input.body as { displayName: string }).displayName);
        owned = [...owned, { ...made, createdAt: "2026-10-26T00:00:00.000Z" }];
        return made;
      },
    });
    const ensure = (displayName?: string) =>
      knowledge.ensureDefaultCandidateKnowledgeBase(workspaceId, displayName);

    expect(await ensure()).toMatchObject({ knowledgeBaseId: "kb-portfolio", created: false });
    expect(await ensure("Portfolio")).toMatchObject({
      knowledgeBaseId: "kb-portfolio",
      created: false,
    });
    expect(await ensure("Project notes")).toEqual({
      storeId,
      knowledgeBaseId: "kb-notes",
      displayName: "Project notes",
      created: true,
    });
    expect(calls.filter(({ operation }) => operation === "POST /v1/knowledge-bases")).toEqual([
      {
        operation: "POST /v1/knowledge-bases",
        input: { body: { displayName: "Project notes", workspaceId } },
      },
    ]);
    // The base just named is the newest, so the first source goes there.
    expect(await ensure()).toMatchObject({ knowledgeBaseId: "kb-notes" });
  });

  it("uploads the file the person picks, and tells a new source from one already held", async () => {
    let held: ApiSchemas["KnowledgeSource"][] = [];
    const { knowledge, calls } = knowledgeOver(
      {
        "GET /v1/knowledge-bases/{knowledgeBaseId}/sources": () => ({ sources: held }),
        "POST /v1/knowledge-bases/{knowledgeBaseId}/sources": () => {
          const added = source("src-1", "ver-1");
          held = [added];
          return added;
        },
      },
      async () => markdown("example-cv.md"),
    );

    const first = await knowledge.importCandidateKnowledgeFile(storeId, "kb-a");
    const again = await knowledge.importCandidateKnowledgeFile(storeId, "kb-a");

    expect(first).toEqual({
      storeId,
      knowledgeBaseId: "kb-a",
      sourceId: "src-1",
      kind: "file",
      versionId: "ver-1",
      version: 1,
      created: true,
      outcome: "added",
    });
    expect(again).toMatchObject({ created: false, outcome: "already-present" });
    const upload = calls.find(({ operation }) => operation.startsWith("POST"));
    expect(upload?.input).toMatchObject({
      path: { knowledgeBaseId: "kb-a" },
      query: { name: "example-cv.md" },
      contentType: "text/markdown",
    });
  });

  it("asks for a file of the same name to be replaced, and says it was", async () => {
    const older = source("src-1", "ver-1");
    const { knowledge, calls } = knowledgeOver(
      {
        "GET /v1/knowledge-bases/{knowledgeBaseId}/sources": () => ({ sources: [older] }),
        "POST /v1/knowledge-bases/{knowledgeBaseId}/sources": () => ({
          ...source("src-1", "ver-2"),
          previousVersions: [
            { versionId: "ver-1", sizeBytes: older.sizeBytes, createdAt: older.createdAt },
          ],
        }),
      },
      async () => markdown("example-cv.md"),
    );

    const result = await knowledge.importCandidateKnowledgeFile(storeId, "kb-a");

    expect(result).toMatchObject({ versionId: "ver-2", version: 2, outcome: "new-version" });
    const upload = calls.find(({ operation }) => operation.startsWith("POST"));
    expect(upload?.input).toMatchObject({ query: { replaceSameName: "true" } });
  });

  it("uploads pasted text as a plain-text file named after its title, without a picker", async () => {
    const pickFile = vi.fn<PickFile>();
    const { knowledge, calls } = knowledgeOver(
      {
        "GET /v1/knowledge-bases/{knowledgeBaseId}/sources": () => ({ sources: [] }),
        "POST /v1/knowledge-bases/{knowledgeBaseId}/sources": () => source("src-2", "ver-2"),
      },
      pickFile,
    );
    const text = "Led the billing migration.\n- Cut deploy time to 10 minutes.";

    const result = await knowledge.importCandidateKnowledgeText(storeId, "kb-a", {
      title: "Migration notes",
      text,
    });

    expect(result).toMatchObject({
      sourceId: "src-2",
      kind: "file",
      created: true,
      outcome: "added",
    });
    expect(pickFile).not.toHaveBeenCalled();
    const upload = calls.find(({ operation }) => operation.startsWith("POST"));
    expect(upload?.input).toMatchObject({
      path: { knowledgeBaseId: "kb-a" },
      query: { name: "Migration notes.pasted.txt" },
      contentType: "text/plain",
    });
    expect(await (upload?.input.body as Blob | undefined)?.text()).toBe(text);
  });

  it("reads a closed picker as a cancelled import, and an unsupported file before any request", async () => {
    const cancelled = knowledgeOver({}, async () => undefined);
    const unsupported = knowledgeOver({}, async () => new File(["x"], "photo.png"));

    await expect(
      cancelled.knowledge.importCandidateKnowledgeFile(storeId, "kb-a"),
    ).rejects.toMatchObject({
      code: "permission-denied",
      message: "Candidate knowledge file import was cancelled.",
    });
    await expect(
      unsupported.knowledge.importCandidateKnowledgeFile(storeId, "kb-a"),
    ).rejects.toMatchObject({ code: "operation-failed", message: expect.stringContaining("PDF") });
    expect([...cancelled.calls, ...unsupported.calls]).toEqual([]);
  });

  describe("in a French screen", () => {
    afterEach(() => activateScreenLocale("en"));

    it("still answers a closed picker with the cancel the screen recognizes", async () => {
      activateScreenLocale("fr");
      const cancelled = knowledgeOver({}, async () => undefined);
      const error = await cancelled.knowledge
        .importCandidateKnowledgeFile(storeId, "kb-a")
        .catch((reason: unknown) => reason);
      expect(isKnowledgeOperationCancelled(error)).toBe(true);
    });
  });

  it.each([
    [413, "example-cv.md is larger than this service accepts."],
    [
      415,
      "example-cv.md: Redakloop takes PDF, DOCX, Markdown and text files, and pull request lists as JSON or CSV.",
    ],
  ])("explains a %i refusal of the upload in the person's words", async (status, message) => {
    const { knowledge, onRefusal } = knowledgeOver(
      {
        "GET /v1/knowledge-bases/{knowledgeBaseId}/sources": () => ({ sources: [] }),
        "POST /v1/knowledge-bases/{knowledgeBaseId}/sources": () => {
          throw new ApiRequestError(status, "refused", "The file was refused.");
        },
      },
      async () => markdown("example-cv.md"),
    );

    await expect(knowledge.importCandidateKnowledgeFile(storeId, "kb-a")).rejects.toMatchObject({
      code: "operation-failed",
      message: expect.stringContaining(message),
    });
    expect(onRefusal).not.toHaveBeenCalled();
  });

  it("selects a base for the workspace's runs, and refuses another store's base", async () => {
    const { knowledge, calls } = knowledgeOver({
      "PUT /v1/workspaces/{workspaceId}/knowledge-selection": () => workspace(["kb-a"]),
    });

    const selected = await knowledge.selectCandidateKnowledgeBase(workspaceId, {
      storeId,
      knowledgeBaseId: "kb-a",
    });
    await expect(
      knowledge.selectCandidateKnowledgeBase(workspaceId, {
        storeId: "desktop-store",
        knowledgeBaseId: "kb-a",
      }),
    ).rejects.toMatchObject({ code: "operation-failed" });

    expect(selected).toEqual({ workspaceId, entries: [{ storeId, knowledgeBaseId: "kb-a" }] });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.input).toEqual({
      path: { workspaceId },
      body: { knowledgeBaseIds: ["kb-a"] },
    });
  });

  it("counts a base's sources as ready", async () => {
    const { knowledge } = knowledgeOver({
      "GET /v1/knowledge-bases/{knowledgeBaseId}/sources": () => ({
        sources: [source("src-1", "ver-1"), source("src-2", "ver-2")],
      }),
    });

    const result = await knowledge.getCandidateKnowledgeReadiness(storeId, "kb-a");

    expect(result).toEqual({
      storeId,
      knowledgeBaseId: "kb-a",
      state: "active",
      sourceCount: 2,
      readyCount: 2,
      blockedCount: 0,
      blockerReasons: [],
    });
  });
});
