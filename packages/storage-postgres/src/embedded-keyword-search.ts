import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import { computeCandidateKnowledgeLexicalManifestChecksum } from "@draft-loop/storage";

import { openEmbeddedTenancy } from "./embedded.js";

const createdAt = "2026-01-05T08:00:00.000Z";
const provenance = {
  storeId: "corpus-store",
  knowledgeBaseId: "corpus-knowledge",
  sourceId: "corpus-source",
  versionId: "corpus-version",
};

export interface EmbeddedKeywordSearch {
  readonly query: (text: string, limit: number) => Promise<readonly ScoredEvidenceChunk[]>;
  readonly close: () => Promise<void>;
}

/** The server's keyword search over the given chunks, as one arm of a retrieval comparison. */
export async function openEmbeddedKeywordSearch(
  corpus: readonly ScoredEvidenceChunk[],
): Promise<EmbeddedKeywordSearch> {
  const tenancy = await openEmbeddedTenancy();
  const storage = tenancy.forTenant("corpus");
  const { knowledgeBaseId, sourceId, versionId, storeId } = provenance;
  await storage.createCandidateKnowledgeStore({ schemaVersion: 1, id: storeId, createdAt });
  await storage.createCandidateKnowledgeBase({
    id: knowledgeBaseId,
    displayName: "Corpus",
    isDefault: false,
    createdAt,
  });
  await storage.createCandidateKnowledgeSource(
    { id: sourceId, knowledgeBaseId, kind: "file", displayName: "corpus.md", createdAt },
    {
      id: versionId,
      mediaType: "text/markdown",
      checksum: "c".repeat(64),
      sizeBytes: 1,
      createdAt,
    },
  );
  const scope = { sources: [provenance] };
  await storage.rebuildCandidateKnowledgeLexicalIndex({
    scope,
    index: {
      indexerId: "fts5-v1",
      manifestChecksum: computeCandidateKnowledgeLexicalManifestChecksum(scope),
    },
    createdAt,
    chunks: corpus.map(({ id, text }, ordinal) => ({
      chunkId: id,
      ordinal,
      lineStart: ordinal + 1,
      lineEnd: ordinal + 1,
      text,
      metadata: { section: "Evidence", provenance },
    })),
  });
  const chunks = new Map(corpus.map((chunk) => [chunk.id, chunk]));
  return {
    query: async (query, limit) => {
      const purpose = "achievement-recall" as const;
      const { hits } = await storage.queryCandidateKnowledge({ purpose, query, scope, limit });
      return hits.flatMap(({ chunkId }) => chunks.get(chunkId) ?? []);
    },
    close: () => tenancy.close(),
  };
}
