import { StorageValidationError } from "@draft-loop/storage/errors";
import {
  type PassageVectorStore,
  passageVectorModelKey,
  requirePassageHashes,
  requirePassageVectors,
} from "@draft-loop/storage/passage-vectors";
import type { SqlSession } from "./sql-client.js";

/** pgvector's text form; each component prints and parses back as the same float32. */
function vectorLiteral(vector: Float32Array): string {
  return `[${Array.from(vector).join(",")}]`;
}

function parseVector(value: unknown, dimensions: number): Float32Array {
  const components: unknown = typeof value === "string" ? JSON.parse(value) : undefined;
  if (!Array.isArray(components) || components.length !== dimensions) {
    throw new StorageValidationError("A stored passage vector has an invalid size");
  }
  return new Float32Array(components as number[]);
}

/** One tenant's passage vectors on Postgres; row-level security confines them. */
export function createPassageVectorStore(client: SqlSession): PassageVectorStore {
  return {
    readPassageVectors: async (workspaceId, identity, textHashes) => {
      const modelKey = passageVectorModelKey(identity);
      const hashes = requirePassageHashes(textHashes);
      if (hashes.length === 0) return new Map();
      const rows = await client.query(
        `SELECT text_hash, vector::text AS vector FROM passage_vectors
         WHERE workspace_id = $1 AND model_key = $2 AND text_hash = ANY($3::text[])`,
        [workspaceId, modelKey, hashes],
      );
      return new Map(
        rows.map((row) => [String(row.text_hash), parseVector(row.vector, identity.dimensions)]),
      );
    },
    savePassageVectors: async (workspaceId, identity, vectors) => {
      const modelKey = passageVectorModelKey(identity);
      const entries = requirePassageVectors(identity, vectors);
      if (entries.length === 0) return;
      await client.query(
        `INSERT INTO passage_vectors (workspace_id, model_key, text_hash, vector)
         SELECT $1, $2, entry.text_hash, entry.vector::public.vector
         FROM unnest($3::text[], $4::text[]) AS entry (text_hash, vector)
         ON CONFLICT (tenant_id, workspace_id, model_key, text_hash) DO NOTHING`,
        [
          workspaceId,
          modelKey,
          entries.map(({ textHash }) => textHash),
          entries.map(({ vector }) => vectorLiteral(vector)),
        ],
      );
    },
  };
}
