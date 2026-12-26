import type { TextEmbedder } from "@draft-loop/embeddings";
import { type PassageVectorStore, passageTextHash } from "@draft-loop/storage/passage-vectors";

import { embeddingStorageIdentity } from "./semantic-candidate-knowledge-retrieval.js";

/** Where a run keeps the vectors of its passages. */
export interface RunPassageVectors {
  readonly store: PassageVectorStore;
  readonly workspaceId: string;
}

/**
 * The embedder, reading a passage's vector from the store when the same model already made it, and
 * saving each one it makes (#4130). Every call saves its own, so a run that stops half-way leaves
 * its share to the next. Queries, the job's requirements, are never stored. The store only saves
 * time: when it cannot be read or written, the passages are embedded as before.
 */
export function withStoredPassageVectors(
  embedder: TextEmbedder,
  { store, workspaceId }: RunPassageVectors,
): TextEmbedder {
  const identity = embeddingStorageIdentity(embedder);
  return {
    identity: embedder.identity,
    dispose: () => embedder.dispose(),
    embed: async (texts, role, options) => {
      if (role !== "document" || texts.length === 0) return embedder.embed(texts, role, options);
      const hashes = texts.map(passageTextHash);
      const vectors = new Map(
        await store.readPassageVectors(workspaceId, identity, hashes).catch(() => []),
      );
      const missing = new Map(
        texts.flatMap((text, index) => {
          const hash = hashes[index] as string;
          return vectors.has(hash) ? [] : [[hash, text] as const];
        }),
      );
      if (missing.size > 0) {
        const made = await embedder.embed([...missing.values()], role, options);
        if (made.length !== missing.size) {
          throw new RangeError(
            `Embedder returned ${made.length} vectors for ${missing.size} texts.`,
          );
        }
        const entries = [...missing.keys()].map((textHash, index) => ({
          textHash,
          vector: made[index] as Float32Array,
        }));
        for (const { textHash, vector } of entries) vectors.set(textHash, vector);
        await store.savePassageVectors(workspaceId, identity, entries).catch(() => undefined);
      }
      return hashes.map((hash) => vectors.get(hash) as Float32Array);
    },
  };
}
