import { expect } from "vitest";

import type { CandidateKnowledgeVectorEmbeddingIdentity } from "./knowledge-vector-index.js";
import { type PassageVectorStore, passageTextHash } from "./passage-vectors.js";

export const fixturePassageModel: CandidateKnowledgeVectorEmbeddingIdentity = {
  modelId: "fictional-embedder",
  revision: "r1",
  modelFileSha256: "a".repeat(64),
  dimensions: 3,
  pooling: "cls",
  runtime: "scripted",
};

/**
 * The contract every passage vector store keeps, for workspaces `owner` and `someone-else`.
 * `other` is another tenant's store on the same backing service.
 */
export async function expectPassageVectorStore(
  store: PassageVectorStore,
  other?: PassageVectorStore,
): Promise<void> {
  const [first, second, third] = ["First line.", "Second line.", "Third line."].map(
    passageTextHash,
  ) as [string, string, string];
  // Components a float32 cannot print in decimal exactly must still come back bit for bit.
  const vector = new Float32Array([0.1, -1 / 3, 1e-12]);
  const read = (workspace: string, hashes: readonly string[], model = fixturePassageModel) =>
    store.readPassageVectors(workspace, model, hashes);

  expect((await read("owner", [first])).size).toBe(0);
  expect((await read("owner", [])).size).toBe(0);
  await store.savePassageVectors("owner", fixturePassageModel, []);
  await store.savePassageVectors("owner", fixturePassageModel, [
    { textHash: first, vector },
    { textHash: second, vector: new Float32Array([1, 0, 0]) },
  ]);
  const found = await read("owner", [first, second, third, first]);
  expect([...found.keys()].sort()).toEqual([first, second].sort());
  expect(found.get(first)).toEqual(vector);

  // A passage keeps its first vector, and a repeated save is not an error.
  await store.savePassageVectors("owner", fixturePassageModel, [
    { textHash: first, vector: new Float32Array([0, 1, 0]) },
    { textHash: third, vector: new Float32Array([0, 0, 1]) },
  ]);
  expect((await read("owner", [first])).get(first)).toEqual(vector);
  expect((await read("owner", [third])).size).toBe(1);

  // Another model never answers for this one; the runtime does not change a vector.
  const nextModel = { ...fixturePassageModel, revision: "r2" };
  expect((await read("owner", [first], nextModel)).size).toBe(0);
  const otherRuntime = { ...fixturePassageModel, runtime: "another" };
  expect((await read("owner", [first], otherRuntime)).size).toBe(1);

  for (const bad of [
    [1, 0],
    [0, 0, 0],
    [Number.NaN, 0, 1],
  ]) {
    await expect(
      store.savePassageVectors("owner", fixturePassageModel, [
        { textHash: first, vector: new Float32Array(bad) },
      ]),
    ).rejects.toThrow("invalid for its model");
  }
  await expect(read("owner", ["First line."])).rejects.toThrow("hashes are invalid");

  expect((await read("someone-else", [first])).size).toBe(0);
  if (other !== undefined) {
    expect((await other.readPassageVectors("owner", fixturePassageModel, [first])).size).toBe(0);
  }
}
