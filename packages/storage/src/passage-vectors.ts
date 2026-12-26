import { createHash } from "node:crypto";

import type { CandidateKnowledgeVectorEmbeddingIdentity } from "./knowledge-vector-index.js";
import { validatedIdentity } from "./knowledge-vector-rules.js";
import { StorageValidationError } from "./storage-errors.js";

/**
 * The vectors of a workspace's evidence passages (#4130), so a run embeds a passage once and
 * later runs, retries and resumed jobs read it. A vector is found by the model that made it and
 * the SHA-256 of the exact text, never by a chunk id: a rebuilt index changes ids, not texts.
 *
 * A vector is derived from candidate material and can reveal its subject, so it is stored,
 * isolated and erased like the passage itself. This module holds the port, its rules and an
 * in-memory implementation for tests; Postgres implements it for the hosted service.
 */

export interface PassageVector {
  /** `passageTextHash` of the exact text the model read. */
  readonly textHash: string;
  readonly vector: Float32Array;
}

export interface PassageVectorStore {
  /** The stored vectors among the asked hashes; a hash without one is absent. */
  readPassageVectors(
    workspaceId: string,
    identity: CandidateKnowledgeVectorEmbeddingIdentity,
    textHashes: readonly string[],
  ): Promise<ReadonlyMap<string, Float32Array>>;
  /** Stores vectors; a passage that already has one for the model keeps it. */
  savePassageVectors(
    workspaceId: string,
    identity: CandidateKnowledgeVectorEmbeddingIdentity,
    vectors: readonly PassageVector[],
  ): Promise<void>;
}

const hexSha256 = /^[0-9a-f]{64}$/u;
const maximumPassagesPerCall = 1_000;

export function passageTextHash(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** One key for everything that changes a vector; the runtime is left out, as for the index. */
export function passageVectorModelKey(input: CandidateKnowledgeVectorEmbeddingIdentity): string {
  const { modelId, revision, modelFileSha256, dimensions, pooling } = validatedIdentity(input);
  return createHash("sha256")
    .update(JSON.stringify([modelId, revision, modelFileSha256, dimensions, pooling]))
    .digest("hex");
}

/** The distinct hashes of a read, checked. */
export function requirePassageHashes(textHashes: readonly string[]): readonly string[] {
  const hashes = [...new Set(textHashes)];
  if (hashes.length > maximumPassagesPerCall || !hashes.every((hash) => hexSha256.test(hash))) {
    throw new StorageValidationError("Passage text hashes are invalid");
  }
  return hashes;
}

/** The vectors of a save, one per hash, each usable for a cosine similarity. */
export function requirePassageVectors(
  identity: CandidateKnowledgeVectorEmbeddingIdentity,
  vectors: readonly PassageVector[],
): readonly PassageVector[] {
  requirePassageHashes(vectors.map(({ textHash }) => textHash));
  for (const { vector } of vectors) {
    if (
      !(vector instanceof Float32Array) ||
      vector.length !== identity.dimensions ||
      !vector.every((component) => Number.isFinite(component)) ||
      vector.every((component) => component === 0)
    ) {
      throw new StorageValidationError("A passage vector is invalid for its model");
    }
  }
  return [...new Map(vectors.map((entry) => [entry.textHash, entry])).values()];
}

/** An in-memory store for one tenant. */
export function createMemoryPassageVectorStore(): PassageVectorStore {
  const stored = new Map<string, Float32Array>();
  const keyOf = (workspaceId: string, modelKey: string, textHash: string) =>
    JSON.stringify([workspaceId, modelKey, textHash]);
  return {
    readPassageVectors: async (workspaceId, identity, textHashes) => {
      const modelKey = passageVectorModelKey(identity);
      const found = new Map<string, Float32Array>();
      for (const textHash of requirePassageHashes(textHashes)) {
        const vector = stored.get(keyOf(workspaceId, modelKey, textHash));
        if (vector !== undefined) found.set(textHash, vector.slice());
      }
      return found;
    },
    savePassageVectors: async (workspaceId, identity, vectors) => {
      const modelKey = passageVectorModelKey(identity);
      for (const { textHash, vector } of requirePassageVectors(identity, vectors)) {
        const key = keyOf(workspaceId, modelKey, textHash);
        if (!stored.has(key)) stored.set(key, vector.slice());
      }
    },
  };
}
