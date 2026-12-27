import { describe, expect, it } from "vitest";
import {
  candidateKnowledgeLexicalHitSchema,
  candidateKnowledgeLexicalRetrievalRequestSchema,
  candidateKnowledgeLexicalRetrievalResultSchema,
  candidateKnowledgeRetrievalScopeSchema,
  candidateKnowledgeRetrievalTraceSchema,
} from "./candidate-knowledge-retrieval.js";

const source = (versionId: string) => ({
  storeId: "store-1",
  knowledgeBaseId: "base-1",
  sourceId: "source-1",
  versionId,
});
const hit = (chunkId: string, bm25Rank: number, versionId = "v1") => ({
  chunkId,
  ordinal: 0,
  lineStart: 1,
  lineEnd: 2,
  text: " Built a queue ",
  metadata: { section: " Experience ", provenance: source(versionId) },
  bm25Rank,
});
const index = { indexerId: "indexer-1", manifestChecksum: "A".repeat(64) };
const outcome = {
  purpose: "factual-checks",
  status: "matched",
  scope: { sources: [source("v1"), source("v2")] },
  index,
  indexedChunkCount: 2,
  selectedChunkCount: 2,
  selectedSourceCount: 1,
};
const result = { ...outcome, hits: [hit("a", -2), hit("b", -1)] };
const trace = {
  ...outcome,
  id: "trace-1",
  workspaceId: "workspace-1",
  operationId: "operation-1",
  queryChecksum: "b".repeat(64),
  latencyMs: 3,
  selectedChunks: [
    { chunkId: "a", bm25Rank: -2 },
    { chunkId: "b", bm25Rank: -1 },
  ],
  createdAt: "2026-12-27T10:00:00.000Z",
};

function paths(parsed: {
  readonly error?: { readonly issues: readonly { readonly path: PropertyKey[] }[] } | undefined;
}): string[] {
  return (parsed.error?.issues ?? []).map((issue) => issue.path.join("."));
}

describe("candidate knowledge retrieval schemas", () => {
  it("trims, lower-cases checksums, fills defaults and freezes every level", () => {
    const parsed = candidateKnowledgeLexicalRetrievalResultSchema.parse(result);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.index).toEqual({ ...index, schemaVersion: 1, manifestChecksum: "a".repeat(64) });
    expect(parsed.hits[0]).toMatchObject({
      text: "Built a queue",
      metadata: { section: "Experience" },
    });
    for (const level of [
      parsed,
      parsed.scope.sources,
      parsed.hits,
      parsed.hits[0]?.metadata.provenance,
    ]) {
      expect(Object.isFrozen(level)).toBe(true);
    }
    const request = { purpose: "factual-checks", query: "q", scope: outcome.scope };
    expect(candidateKnowledgeLexicalRetrievalRequestSchema.parse(request).limit).toBe(20);
  });

  it("refuses a scope whose sources repeat or are out of order", () => {
    const scope = (...versions: string[]) =>
      candidateKnowledgeRetrievalScopeSchema.safeParse({ sources: versions.map(source) });
    expect(scope("v1", "v2").success).toBe(true);
    expect(paths(scope("v1", "v1"))).toEqual(["sources.1"]);
    expect(paths(scope("v2", "v1"))).toEqual(["sources.1"]);
  });

  it("refuses lines out of order and unsafe identifiers", () => {
    const parse = (change: object) =>
      paths(candidateKnowledgeLexicalHitSchema.safeParse({ ...hit("a", 0), ...change }));
    expect(parse({ lineEnd: 0 })).toEqual(["lineEnd"]);
    expect(parse({ chunkId: "../a" })).toEqual(["chunkId"]);
  });

  it.each([
    ["repeats a chunk", { hits: [hit("a", -2), hit("a", -1)] }, "hits.1.chunkId"],
    ["ranks out of order", { hits: [hit("a", -1), hit("b", -2)] }, "hits.1"],
    ["breaks a tie out of order", { hits: [hit("b", -1), hit("a", -1)] }, "hits.1"],
    ["miscounts chunks", { selectedChunkCount: 1 }, "selectedChunkCount"],
    ["miscounts sources", { selectedSourceCount: 2 }, "selectedSourceCount"],
    ["matches without an index", { index: null }, "index"],
    [
      "leaves the scope",
      { hits: [hit("a", -2), hit("b", -1, "v3")], selectedSourceCount: 2 },
      "hits.1.metadata.provenance",
    ],
  ])("refuses a result that %s", (_name, change, path) => {
    const parsed = candidateKnowledgeLexicalRetrievalResultSchema.safeParse({
      ...result,
      ...change,
    });
    expect(paths(parsed)).toEqual([path]);
  });

  it("holds a trace to the same rules, without the query or any text", () => {
    const parse = (change: object) =>
      paths(candidateKnowledgeRetrievalTraceSchema.safeParse({ ...trace, ...change }));
    expect(parse({})).toEqual([]);
    expect(parse({ query: "secret" })).toEqual([""]);
    expect(parse({ selectedChunks: [...trace.selectedChunks].reverse() })).toEqual([
      "selectedChunks.1",
    ]);
    expect(parse({ status: "no-query" })).toEqual(["selectedChunks", "selectedSourceCount"]);
  });
});
