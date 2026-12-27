import { candidateEvidenceKinds } from "@draft-loop/domain/candidate-evidence-kind";
import { StorageValidationError } from "@draft-loop/storage/errors";
import { afterEach, describe, expect, it } from "vitest";
import { openEmbeddedTenancy } from "./embedded.js";

const createdAt = "2026-10-21T10:00:00.000Z";
const closes: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(closes.splice(0).map((close) => close()));
});

/** A knowledge base with two file sources. */
async function openWithSources() {
  const tenancy = await openEmbeddedTenancy();
  closes.push(tenancy.close);
  const storage = tenancy.forTenant("tenant-a");
  await storage.createCandidateKnowledgeBase({
    id: "ckb-1",
    displayName: "Career",
    isDefault: true,
    createdAt,
  });
  for (const id of ["source-1", "source-2"]) {
    await storage.createCandidateKnowledgeSource(
      { id, knowledgeBaseId: "ckb-1", kind: "file", displayName: `${id}.md`, createdAt },
      {
        id: `${id}-v1`,
        mediaType: "text/markdown",
        checksum: "a".repeat(64),
        sizeBytes: 1,
        createdAt,
      },
    );
  }
  const append = (sourceId: string, kind: string | null) =>
    storage.appendCandidateKnowledgeSourceEvidenceKindOverride("ckb-1", sourceId, {
      kind,
      createdAt,
    });
  const current = async () =>
    (await storage.listCandidateKnowledgeSourceEvidenceKindOverrides("ckb-1")).map(
      ({ sourceId, sequence, kind }) => [sourceId, sequence, kind],
    );
  return { append, current };
}

describe("source evidence kind overrides", () => {
  it("uses the latest kind of each source, and none once it is cleared", async () => {
    const { append, current } = await openWithSources();
    await append("source-1", "cv");
    await append("source-1", "notes");
    await append("source-2", "work-journal");
    expect(await current()).toEqual([
      ["source-1", 2, "notes"],
      ["source-2", 1, "work-journal"],
    ]);

    await append("source-1", null);
    expect(await current()).toEqual([["source-2", 1, "work-journal"]]);
  });

  it("stores every kind the product knows", async () => {
    const { append, current } = await openWithSources();
    for (const kind of candidateEvidenceKinds) {
      await append("source-1", kind);
      expect((await current())[0]?.[2]).toBe(kind);
    }
  });

  it("refuses an unknown kind and an unknown source", async () => {
    const { append } = await openWithSources();
    await expect(append("source-1", "diary")).rejects.toBeInstanceOf(StorageValidationError);
    await expect(append("missing", "cv")).rejects.toBeInstanceOf(StorageValidationError);
  });
});
