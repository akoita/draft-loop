import type {
  CandidateKnowledgeBaseStoragePort,
  ManagedCandidateKnowledgeSourceVersionRecord,
} from "./ports/candidate-knowledge.js";
import type { CandidateKnowledgeLexicalStoragePort } from "./ports/retrieval.js";

/** The identity of one tenant's candidate knowledge store. */
export interface CandidateKnowledgeStoreDescriptor {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly createdAt: string;
}

/** A pinned source version's record with the bytes that match its checksum. */
export interface ManagedCandidateKnowledgeSourceVersionReadResult {
  readonly metadata: ManagedCandidateKnowledgeSourceVersionRecord;
  readonly bytes: Uint8Array;
}

/**
 * The candidate-knowledge operations a run and a career profile's derivation use: the selection's
 * lifecycle check, the sensitivity rules, the lexical projection and its queries, the source
 * records and the bytes of pinned source versions.
 */
export interface CandidateKnowledgeRunStore
  extends Pick<
      CandidateKnowledgeBaseStoragePort,
      | "getCandidateKnowledgeBaseLifecycleReadiness"
      | "getCandidateKnowledgeSourceSensitivityRules"
      | "getCandidateKnowledgeSource"
      | "listCandidateKnowledgeSourceEvidenceKindOverrides"
    >,
    Pick<
      CandidateKnowledgeLexicalStoragePort,
      | "inspectCandidateKnowledgeLexicalIndex"
      | "queryCandidateKnowledge"
      | "rebuildCandidateKnowledgeLexicalIndex"
    > {
  readonly descriptor: CandidateKnowledgeStoreDescriptor;
  readonly readManagedCandidateKnowledgeSourceVersion: (
    knowledgeBaseId: string,
    sourceId: string,
    versionId: string,
  ) => Promise<ManagedCandidateKnowledgeSourceVersionReadResult | undefined>;
  readonly close: () => Promise<void>;
}
