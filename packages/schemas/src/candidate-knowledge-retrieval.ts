import { z } from "zod";
import {
  nonEmptyString,
  sha256ChecksumSchema,
  strictTimestampSchema,
} from "./schema-primitives.js";

/**
 * Keyword search over a candidate's stored evidence: its scope, chunks, requests, results and the
 * content-free trace of each search. These schemas are the only definition of those shapes.
 */

const schemaVersion = z.literal(1).default(1);

export const maximumCandidateKnowledgeRetrievalQueryLength = 2_000 as const;
const maximumScopeSourceCount = 1_024;
export const maximumCandidateKnowledgeRetrievalChunkCount = 100 as const;
export const maximumCandidateKnowledgeRetrievalChunkTextLength = 4_000 as const;
export const maximumCandidateKnowledgeRetrievalIndexedChunkCount = 100_000 as const;
const maximumBm25Rank = 1_000_000_000;
const maximumLatencyMs = 86_400_000;

const identifierSchema = nonEmptyString
  .max(120)
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/u, "must be a safe opaque identifier");
const metadataTextSchema = nonEmptyString.max(160);
const countSchema = z.number().int().nonnegative();
const bm25RankSchema = z.number().min(-maximumBm25Rank).max(maximumBm25Rank);

/** The only query purposes the search accepts. */
export const candidateKnowledgeRetrievalPurposes = [
  "opportunity-requirements",
  "achievement-recall",
  "factual-checks",
  "contradiction-detection",
  "critic-review",
] as const;
const purposeSchema = z.enum(candidateKnowledgeRetrievalPurposes);
export type CandidateKnowledgeRetrievalPurpose = z.output<typeof purposeSchema>;

/** Visible outcomes distinguish missing, stale and empty retrieval from a match. */
const statusSchema = z.enum(["matched", "bounded-fallback", "not-indexed", "stale", "no-query"]);
export type CandidateKnowledgeRetrievalStatus = z.output<typeof statusSchema>;

/** Exact, path-free identity of one source version. */
export const candidateKnowledgeRetrievalSourceVersionReferenceSchema = z
  .strictObject({
    storeId: identifierSchema,
    knowledgeBaseId: identifierSchema,
    sourceId: identifierSchema,
    versionId: identifierSchema,
  })
  .readonly();
export type CandidateKnowledgeRetrievalSourceVersionReference = z.output<
  typeof candidateKnowledgeRetrievalSourceVersionReferenceSchema
>;

function referenceKey(reference: CandidateKnowledgeRetrievalSourceVersionReference): string {
  return JSON.stringify([
    reference.storeId,
    reference.knowledgeBaseId,
    reference.sourceId,
    reference.versionId,
  ]);
}

/** The exact source versions a query may inspect, unique and in canonical order. */
export const candidateKnowledgeRetrievalScopeSchema = z
  .strictObject({
    sources: z
      .array(candidateKnowledgeRetrievalSourceVersionReferenceSchema)
      .min(1)
      .max(maximumScopeSourceCount)
      .readonly(),
  })
  .superRefine(({ sources }, context) => {
    const keys = sources.map(referenceKey);
    const seen = new Set<string>();
    for (const [index, key] of keys.entries()) {
      const path = ["sources", index];
      if (seen.has(key)) {
        context.addIssue({
          code: "custom",
          path,
          message: "source-version references must be unique",
        });
      }
      if (key < (keys[index - 1] ?? "")) {
        context.addIssue({
          code: "custom",
          path,
          message: "source-version references must use canonical order",
        });
      }
      seen.add(key);
    }
  })
  .readonly();
export type CandidateKnowledgeRetrievalScopeInput = z.input<
  typeof candidateKnowledgeRetrievalScopeSchema
>;
export type CandidateKnowledgeRetrievalScope = z.output<
  typeof candidateKnowledgeRetrievalScopeSchema
>;

const chunkMetadataSchema = z
  .strictObject({
    careerEntity: metadataTextSchema.exactOptional(),
    date: metadataTextSchema.exactOptional(),
    section: metadataTextSchema.exactOptional(),
    technology: metadataTextSchema.exactOptional(),
    project: metadataTextSchema.exactOptional(),
    credential: metadataTextSchema.exactOptional(),
    provenance: candidateKnowledgeRetrievalSourceVersionReferenceSchema,
  })
  .readonly();

const chunkFields = {
  chunkId: identifierSchema,
  ordinal: countSchema,
  lineStart: countSchema,
  lineEnd: countSchema,
  text: nonEmptyString.max(maximumCandidateKnowledgeRetrievalChunkTextLength),
  metadata: chunkMetadataSchema,
};
const linesInOrder = (chunk: { readonly lineStart: number; readonly lineEnd: number }): boolean =>
  chunk.lineEnd >= chunk.lineStart;
const linesOutOfOrder = { path: ["lineEnd"], message: "lineEnd must not precede lineStart" };

/** One source-version-scoped chunk of the keyword index. */
export const candidateKnowledgeLexicalChunkSchema = z
  .strictObject(chunkFields)
  .refine(linesInOrder, linesOutOfOrder)
  .readonly();
export type CandidateKnowledgeLexicalChunkInput = z.input<
  typeof candidateKnowledgeLexicalChunkSchema
>;
export type CandidateKnowledgeLexicalChunk = z.output<typeof candidateKnowledgeLexicalChunkSchema>;

/** A chunk a query selected, with its rank: the lower, the closer. */
export const candidateKnowledgeLexicalHitSchema = z
  .strictObject({ ...chunkFields, bm25Rank: bm25RankSchema })
  .refine(linesInOrder, linesOutOfOrder)
  .readonly();
export type CandidateKnowledgeLexicalHit = z.output<typeof candidateKnowledgeLexicalHitSchema>;

/** Which index answered: its indexer and the checksum of its source-version manifest. */
export const candidateKnowledgeLexicalIndexIdentitySchema = z
  .strictObject({
    schemaVersion,
    indexerId: identifierSchema,
    manifestChecksum: sha256ChecksumSchema,
  })
  .readonly();
export type CandidateKnowledgeLexicalIndexIdentityInput = z.input<
  typeof candidateKnowledgeLexicalIndexIdentitySchema
>;
export type CandidateKnowledgeLexicalIndexIdentity = z.output<
  typeof candidateKnowledgeLexicalIndexIdentitySchema
>;

export const candidateKnowledgeLexicalRetrievalRequestSchema = z
  .strictObject({
    schemaVersion,
    purpose: purposeSchema,
    /** Transient: a trace keeps the query's checksum, never its text. */
    query: z.string().trim().max(maximumCandidateKnowledgeRetrievalQueryLength),
    scope: candidateKnowledgeRetrievalScopeSchema,
    limit: z
      .number()
      .int()
      .positive()
      .max(maximumCandidateKnowledgeRetrievalChunkCount)
      .default(20),
  })
  .readonly();
export type CandidateKnowledgeLexicalRetrievalRequestInput = z.input<
  typeof candidateKnowledgeLexicalRetrievalRequestSchema
>;

/** What a result and its trace both report about one search. */
const outcomeFields = {
  purpose: purposeSchema,
  status: statusSchema,
  scope: candidateKnowledgeRetrievalScopeSchema,
  index: candidateKnowledgeLexicalIndexIdentitySchema.nullable(),
  indexedChunkCount: countSchema.max(maximumCandidateKnowledgeRetrievalIndexedChunkCount),
  selectedChunkCount: countSchema.max(maximumCandidateKnowledgeRetrievalChunkCount),
  selectedSourceCount: countSchema.max(maximumScopeSourceCount),
};

interface SearchOutcome {
  readonly status: CandidateKnowledgeRetrievalStatus;
  readonly scope: CandidateKnowledgeRetrievalScope;
  readonly index: CandidateKnowledgeLexicalIndexIdentity | null;
  readonly indexedChunkCount: number;
  readonly selectedChunkCount: number;
  readonly selectedSourceCount: number;
}

/** Checks that the counts, the status and the ranked chunks of one search agree. */
function addOutcomeIssues(
  outcome: SearchOutcome,
  field: "hits" | "selectedChunks",
  chunks: readonly { readonly chunkId: string; readonly bm25Rank: number }[],
  context: z.RefinementCtx,
): void {
  const issue = (path: (string | number)[], message: string): void =>
    context.addIssue({ code: "custom", path, message });
  const chunkIds = new Set<string>();
  for (const [index, chunk] of chunks.entries()) {
    if (chunkIds.has(chunk.chunkId)) issue([field, index, "chunkId"], "chunk ids must be unique");
    chunkIds.add(chunk.chunkId);
    const previous = chunks[index - 1];
    if (
      previous !== undefined &&
      (previous.bm25Rank > chunk.bm25Rank ||
        (previous.bm25Rank === chunk.bm25Rank && previous.chunkId > chunk.chunkId))
    ) {
      issue([field, index], `${field} must use canonical BM25 order`);
    }
  }
  if (outcome.selectedChunkCount !== chunks.length) {
    issue(["selectedChunkCount"], `must equal the number of ${field}`);
  }
  if (outcome.selectedSourceCount > outcome.scope.sources.length) {
    issue(["selectedSourceCount"], "must not exceed the number of scoped source versions");
  }
  if (outcome.status === "matched" || outcome.status === "bounded-fallback") {
    if (chunks.length === 0) issue([field], "this status requires at least one chunk");
    if (outcome.index === null) issue(["index"], "this status requires an index identity");
    return;
  }
  if (chunks.length > 0) issue([field], "this status must not contain chunks");
  if (outcome.selectedSourceCount !== 0) {
    issue(["selectedSourceCount"], "must be zero when no chunks are selected");
  }
  if (outcome.status === "not-indexed") {
    if (outcome.index !== null) {
      issue(["index"], "not-indexed status must not claim an index identity");
    }
    if (outcome.indexedChunkCount !== 0) {
      issue(["indexedChunkCount"], "not-indexed status must report zero indexed chunks");
    }
  }
  if (outcome.status === "stale" && outcome.index === null) {
    issue(["index"], "stale status requires the stale index identity");
  }
}

export const candidateKnowledgeLexicalRetrievalResultSchema = z
  .strictObject({
    schemaVersion,
    ...outcomeFields,
    hits: z
      .array(candidateKnowledgeLexicalHitSchema)
      .max(maximumCandidateKnowledgeRetrievalChunkCount)
      .readonly(),
  })
  .superRefine((result, context) => {
    addOutcomeIssues(result, "hits", result.hits, context);
    const scopeKeys = new Set(result.scope.sources.map(referenceKey));
    const hitKeys = result.hits.map((hit) => referenceKey(hit.metadata.provenance));
    for (const [index, key] of hitKeys.entries()) {
      if (!scopeKeys.has(key)) {
        context.addIssue({
          code: "custom",
          path: ["hits", index, "metadata", "provenance"],
          message: "must reference an exact source version in scope",
        });
      }
    }
    if (hitKeys.length > 0 && result.selectedSourceCount !== new Set(hitKeys).size) {
      context.addIssue({
        code: "custom",
        path: ["selectedSourceCount"],
        message: "must equal the number of distinct hit source versions",
      });
    }
  })
  .readonly();
export type CandidateKnowledgeLexicalRetrievalResult = z.output<
  typeof candidateKnowledgeLexicalRetrievalResultSchema
>;

/** Content-free, immutable evidence of one search in a workspace. */
export const candidateKnowledgeRetrievalTraceSchema = z
  .strictObject({
    schemaVersion,
    id: identifierSchema,
    workspaceId: identifierSchema,
    operationId: identifierSchema,
    queryChecksum: sha256ChecksumSchema,
    ...outcomeFields,
    latencyMs: countSchema.max(maximumLatencyMs),
    selectedChunks: z
      .array(z.strictObject({ chunkId: identifierSchema, bm25Rank: bm25RankSchema }).readonly())
      .max(maximumCandidateKnowledgeRetrievalChunkCount)
      .readonly(),
    createdAt: strictTimestampSchema,
  })
  .superRefine((trace, context) =>
    addOutcomeIssues(trace, "selectedChunks", trace.selectedChunks, context),
  )
  .readonly();
export type CandidateKnowledgeRetrievalTraceInput = z.input<
  typeof candidateKnowledgeRetrievalTraceSchema
>;
export type CandidateKnowledgeRetrievalTrace = z.output<
  typeof candidateKnowledgeRetrievalTraceSchema
>;
