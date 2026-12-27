import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestKnowledge, openTestKnowledgeStore } from "./embedded-test-support.js";
import { createCandidateKnowledgeStoreService } from "./knowledge-base.js";

const createdAt = "2026-08-30T09:00:00.000Z";
const snapshotFailure =
  "The selected candidate knowledge base selection snapshot could not be created.";
const indexFailure = "The candidate knowledge lexical index could not be synchronized.";

describe("candidate knowledge selection and retrieval", () => {
  let parent: string;

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), "draft-loop-knowledge-base-"));
  });

  afterEach(async () => {
    await rm(parent, { recursive: true, force: true });
  });

  /** A knowledge store whose one knowledge base holds one source with `text`. */
  async function store(suffix: string, text: string) {
    const storeRoot = join(parent, suffix);
    const sourcePath = join(parent, `${suffix}.md`);
    await writeFile(sourcePath, text, "utf8");
    const ids = [`store-${suffix}`, `ckb-${suffix}`, `source-${suffix}`, `version-${suffix}`];
    const knowledge = createTestKnowledge({
      generateId: () => ids.shift() ?? "unexpected-id",
      now: () => createdAt,
    });
    const knowledgeBaseId = `ckb-${suffix}`;
    await knowledge.initializeStore({ storeRoot });
    await knowledge.importKnowledgeSourceFile({ storeRoot, knowledgeBaseId, sourcePath });
    return { storeRoot, knowledgeBaseId };
  }

  function countingOpener() {
    const close = vi.fn(async () => undefined);
    const open = vi.fn(async (root: string) => ({
      ...(await openTestKnowledgeStore(root)),
      close,
    }));
    return { open, close };
  }

  it("pins the latest version of each source without paths, names or content", async () => {
    const selection = await store("a", "Local candidate evidence");
    const { open, close } = countingOpener();
    const service = createCandidateKnowledgeStoreService({ now: () => createdAt, open });

    const snapshot = await service.createKnowledgeSelectionSnapshot({ selections: [selection] });

    expect(snapshot).toMatchObject({
      schemaVersion: 1,
      capturedAt: createdAt,
      entries: [
        {
          storeId: "store-a",
          knowledgeBaseId: "ckb-a",
          sources: [
            {
              sourceId: "source-a",
              versionId: "version-a",
              lifecycleRevision: { knowledgeBaseState: "active", managed: true, version: 1 },
            },
          ],
        },
      ],
    });
    expect(Object.isFrozen(snapshot.entries[0]?.sources[0])).toBe(true);
    const serialized = JSON.stringify(snapshot);
    for (const secret of [selection.storeRoot, "a.md", "Local candidate evidence", "checksum"]) {
      expect(serialized).not.toContain(secret);
    }
    expect(open).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it("requires approval to combine knowledge bases, before opening any store", async () => {
    const { open } = countingOpener();
    const service = createCandidateKnowledgeStoreService({ open });

    await expect(
      service.createKnowledgeSelectionSnapshot({
        selections: [
          { storeRoot: "one", knowledgeBaseId: "one" },
          { storeRoot: "two", knowledgeBaseId: "two" },
        ],
      }),
    ).rejects.toThrow(snapshotFailure);
    expect(open).not.toHaveBeenCalled();
  });

  it("refuses a missing, archived or repeated knowledge base and closes the store", async () => {
    const selection = await store("a", "Private evidence.");
    const { open, close } = countingOpener();
    const service = createCandidateKnowledgeStoreService({ open });

    await expect(
      service.createKnowledgeSelectionSnapshot({
        selections: [{ ...selection, knowledgeBaseId: "missing" }],
      }),
    ).rejects.toThrow(snapshotFailure);
    expect(close).toHaveBeenCalledOnce();
    await expect(
      service.createKnowledgeSelectionSnapshot({
        combinationApproved: true,
        selections: [selection, selection],
      }),
    ).rejects.toThrow(snapshotFailure);

    const archived = createCandidateKnowledgeStoreService({
      open: async (root) => ({
        ...(await openTestKnowledgeStore(root)),
        getCandidateKnowledgeBaseLifecycleReadiness: async () => ({ state: "archived" }) as never,
      }),
    });
    await expect(
      archived.createKnowledgeSelectionSnapshot({ selections: [selection] }),
    ).rejects.toThrow(snapshotFailure);
    await expect(
      archived.queryCandidateKnowledge({
        selections: [selection],
        purpose: "critic-review",
        query: "Private",
      }),
    ).rejects.toThrow(indexFailure);
  });

  it("combines approved knowledge bases in one deterministic order", async () => {
    const last = await store("z", "Shared platform delivery.");
    const first = await store("a", "Shared platform delivery.");
    const service = createCandidateKnowledgeStoreService();
    const command = { combinationApproved: true, selections: [last, first] };

    const snapshot = await service.createKnowledgeSelectionSnapshot(command);
    const result = await service.queryCandidateKnowledge({
      ...command,
      purpose: "factual-checks",
      query: "platform",
      limit: 4,
    });

    const order = ["store-a", "store-z"];
    expect(snapshot.entries.map((entry) => entry.storeId)).toEqual(order);
    expect(result.status).toBe("matched");
    expect(result.hits.map((hit) => hit.metadata.provenance.storeId)).toEqual(order);
    expect(result.diagnostics.map((diagnostic) => diagnostic.storeId)).toEqual(order);
    expect(JSON.stringify(result)).not.toContain(parent);
  });

  it("refuses to index a source whose bytes do not match their version", async () => {
    const selection = await store("a", "Integrity-checked evidence.");
    const service = createCandidateKnowledgeStoreService({
      open: async (root) => ({
        ...(await openTestKnowledgeStore(root)),
        readManagedCandidateKnowledgeSourceVersion: async () => {
          throw new Error(`checksum mismatch in ${root}`);
        },
      }),
    });

    await expect(
      service.queryCandidateKnowledge({
        selections: [selection],
        purpose: "factual-checks",
        query: "Integrity",
      }),
    ).rejects.toThrow(indexFailure);
  });
});
