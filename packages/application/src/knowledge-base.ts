import type {
  CandidateKnowledgeSelectionSnapshot,
  CandidateKnowledgeSelectionSnapshotEntryInput,
} from "@draft-loop/domain";
import { createCandidateKnowledgeSelectionSnapshot } from "@draft-loop/domain";
import { ingestBytes } from "@draft-loop/ingestion";
import type {
  CandidateKnowledgeLexicalHit,
  CandidateKnowledgeRetrievalPurpose,
  CandidateKnowledgeRetrievalScopeInput,
  CandidateKnowledgeRetrievalStatus,
} from "@draft-loop/schemas";
import type {
  CandidateKnowledgeBaseLifecycleReadinessRecord,
  CandidateKnowledgeLexicalIndexRecord,
} from "@draft-loop/storage";
import {
  type CandidateKnowledgeQueryBatch,
  createCandidateKnowledgeLexicalQueryRuntime,
  lexicalIndexFailure,
} from "./candidate-knowledge-query-batch.js";
import { toKnowledgeSelectionSnapshotEntry } from "./knowledge-selection-entry.js";
import { type KnowledgeStoreOpener, openKnowledgeStore } from "./knowledge-store-opener.js";
import { monotonicTimestamp } from "./monotonic-timestamp.js";
import { requireText, useKnowledgeStore } from "./use-knowledge-store.js";

export interface CreateKnowledgeSelectionSnapshotSelection {
  readonly storeRoot: string;
  readonly knowledgeBaseId: string;
}

export interface CreateKnowledgeSelectionSnapshotCommand {
  readonly selections: readonly CreateKnowledgeSelectionSnapshotSelection[];
  readonly combinationApproved?: boolean;
}

export type KnowledgeSelectionSnapshot = CandidateKnowledgeSelectionSnapshot;
export type KnowledgeBaseLifecycleReadinessResult = CandidateKnowledgeBaseLifecycleReadinessRecord;

/** Rebuild the exact, replaceable lexical projection for each selected CKB. */
export interface RebuildCandidateKnowledgeLexicalIndexesCommand
  extends CreateKnowledgeSelectionSnapshotCommand {
  readonly createdAt?: string;
}

export interface CandidateKnowledgeRetrievalDiagnostic {
  readonly storeId: string;
  readonly knowledgeBaseId: string;
  readonly scope: CandidateKnowledgeRetrievalScopeInput;
  readonly status: CandidateKnowledgeRetrievalStatus;
  readonly indexedChunkCount: number;
  readonly selectedChunkCount: number;
  readonly selectedSourceCount: number;
  readonly index: CandidateKnowledgeLexicalIndexRecord["index"] | null;
  readonly selectedChunks: readonly {
    readonly chunkId: string;
    readonly bm25Rank: number;
  }[];
}

/** Path-free result of explicit multi-CKB retrieval and deterministic fusion. */
export interface CandidateKnowledgeRetrievalResult {
  readonly status: CandidateKnowledgeRetrievalStatus;
  readonly indexedChunkCount: number;
  readonly selectedChunkCount: number;
  readonly selectedSourceCount: number;
  readonly hits: readonly CandidateKnowledgeLexicalHit[];
  readonly diagnostics: readonly CandidateKnowledgeRetrievalDiagnostic[];
}

export interface QueryCandidateKnowledgeCommand
  extends RebuildCandidateKnowledgeLexicalIndexesCommand {
  readonly purpose: CandidateKnowledgeRetrievalPurpose;
  readonly query: string;
  readonly limit?: number;
}

/** What a run and a profile derivation read from the selected knowledge bases. */
export interface CandidateKnowledgeStoreService {
  readonly createKnowledgeSelectionSnapshot: (
    command: CreateKnowledgeSelectionSnapshotCommand,
  ) => Promise<KnowledgeSelectionSnapshot>;
  readonly rebuildCandidateKnowledgeLexicalIndexes: (
    command: RebuildCandidateKnowledgeLexicalIndexesCommand,
  ) => Promise<readonly CandidateKnowledgeLexicalIndexRecord[]>;
  readonly queryCandidateKnowledge: (
    command: QueryCandidateKnowledgeCommand,
  ) => Promise<CandidateKnowledgeRetrievalResult>;
  readonly createCandidateKnowledgeQueryBatch: (
    command: RebuildCandidateKnowledgeLexicalIndexesCommand,
  ) => CandidateKnowledgeQueryBatch;
}

export interface CandidateKnowledgeStoreServiceDependencies {
  readonly now?: () => string;
  readonly open?: KnowledgeStoreOpener;
  /** @internal Deterministic byte-normalization seam for CKB lexical indexing. */
  readonly ingestBytes?: typeof ingestBytes;
}

function selectionSnapshotFailure(): Error {
  return new Error(
    "The selected candidate knowledge base selection snapshot could not be created.",
  );
}

export function createCandidateKnowledgeStoreService(
  dependencies: CandidateKnowledgeStoreServiceDependencies = {},
): CandidateKnowledgeStoreService {
  const open = dependencies.open ?? openKnowledgeStore;
  const now = monotonicTimestamp(dependencies.now ?? (() => new Date().toISOString()));

  const createKnowledgeSelectionSnapshot: CandidateKnowledgeStoreService["createKnowledgeSelectionSnapshot"] =
    async ({ selections, combinationApproved }) => {
      try {
        if (selections.length === 0 || (selections.length > 1 && combinationApproved !== true)) {
          throw selectionSnapshotFailure();
        }
        const entries: CandidateKnowledgeSelectionSnapshotEntryInput[] = [];
        for (const selection of selections) {
          const storeRoot = requireText(selection.storeRoot, "Candidate knowledge store root");
          const knowledgeBaseId = requireText(
            selection.knowledgeBaseId,
            "Candidate knowledge base id",
          );
          const entry = await useKnowledgeStore(open, storeRoot, async (store) => {
            const readiness =
              await store.getCandidateKnowledgeBaseLifecycleReadiness(knowledgeBaseId);
            if (readiness === undefined) throw selectionSnapshotFailure();
            return toKnowledgeSelectionSnapshotEntry(
              store.descriptor.id,
              readiness,
              selectionSnapshotFailure,
            );
          });
          entries.push(entry);
        }
        // The snapshot refuses a knowledge base selected twice.
        return createCandidateKnowledgeSelectionSnapshot({ capturedAt: now(), entries });
      } catch {
        throw selectionSnapshotFailure();
      }
    };

  const lexical = createCandidateKnowledgeLexicalQueryRuntime({
    createSnapshot: createKnowledgeSelectionSnapshot,
    open,
    ingestBytes: dependencies.ingestBytes ?? ingestBytes,
    now,
  });

  return {
    createKnowledgeSelectionSnapshot,
    rebuildCandidateKnowledgeLexicalIndexes: async (command) => {
      const prepared = await lexical.synchronize(command, false);
      return Object.freeze(
        prepared.map(({ rebuilt }) => {
          if (rebuilt === undefined) throw lexicalIndexFailure();
          return rebuilt;
        }),
      );
    },
    queryCandidateKnowledge: lexical.query,
    createCandidateKnowledgeQueryBatch: lexical.createBatch,
  };
}

export const { createKnowledgeSelectionSnapshot } = createCandidateKnowledgeStoreService();
