import type {
  CandidateKnowledgeLexicalChunkInput,
  CandidateKnowledgeLexicalIndexIdentity,
  CandidateKnowledgeLexicalIndexIdentityInput,
  CandidateKnowledgeLexicalRetrievalRequestInput,
  CandidateKnowledgeLexicalRetrievalResult,
  CandidateKnowledgeRetrievalScope,
  CandidateKnowledgeRetrievalScopeInput,
  CandidateKnowledgeRetrievalStatus,
  CandidateKnowledgeRetrievalTrace,
  CandidateKnowledgeRetrievalTraceInput,
} from "@draft-loop/schemas";

/** Complete replacement of one CKB's deterministic lexical projection. */
export interface CandidateKnowledgeLexicalIndexRebuildInput {
  readonly scope: CandidateKnowledgeRetrievalScopeInput;
  readonly index: CandidateKnowledgeLexicalIndexIdentityInput;
  readonly chunks: readonly CandidateKnowledgeLexicalChunkInput[];
  readonly createdAt: string;
}

export interface CandidateKnowledgeLexicalIndexRecord {
  readonly scope: CandidateKnowledgeRetrievalScope;
  readonly index: CandidateKnowledgeLexicalIndexIdentity;
  readonly indexedChunkCount: number;
  readonly createdAt: string;
  readonly stale: boolean;
}

export type CandidateKnowledgeLexicalIndexInspectionStatus = Extract<
  CandidateKnowledgeRetrievalStatus,
  "matched" | "stale" | "not-indexed"
>;

export interface CandidateKnowledgeLexicalIndexInspection {
  readonly status: CandidateKnowledgeLexicalIndexInspectionStatus;
  readonly requestedScope: CandidateKnowledgeRetrievalScope;
  readonly index: CandidateKnowledgeLexicalIndexIdentity | null;
  readonly indexedScope: CandidateKnowledgeRetrievalScope | null;
  readonly indexedChunkCount: number;
}

export interface CandidateKnowledgeRetrievalTraceListOptions {
  readonly operationId?: string;
  readonly limit?: number;
}

export interface CandidateKnowledgeLexicalStoragePort {
  readonly rebuildCandidateKnowledgeLexicalIndex: (
    input: CandidateKnowledgeLexicalIndexRebuildInput,
  ) => Promise<CandidateKnowledgeLexicalIndexRecord>;
  readonly inspectCandidateKnowledgeLexicalIndex: (
    scope: CandidateKnowledgeRetrievalScopeInput,
    index?: CandidateKnowledgeLexicalIndexIdentityInput,
  ) => Promise<CandidateKnowledgeLexicalIndexInspection>;
  readonly queryCandidateKnowledge: (
    request: CandidateKnowledgeLexicalRetrievalRequestInput,
  ) => Promise<CandidateKnowledgeLexicalRetrievalResult>;
  readonly appendCandidateKnowledgeRetrievalTrace: (
    input: CandidateKnowledgeRetrievalTraceInput,
  ) => Promise<CandidateKnowledgeRetrievalTrace>;
  readonly getCandidateKnowledgeRetrievalTrace: (
    workspaceId: string,
    traceId: string,
  ) => Promise<CandidateKnowledgeRetrievalTrace | undefined>;
  readonly listCandidateKnowledgeRetrievalTraces: (
    workspaceId: string,
    options?: CandidateKnowledgeRetrievalTraceListOptions,
  ) => Promise<readonly CandidateKnowledgeRetrievalTrace[]>;
}
