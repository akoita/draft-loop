import type { BlobStoragePort } from "@draft-loop/storage";
import { StorageValidationError } from "@draft-loop/storage/errors";
import type { CandidateKnowledgeRunStore } from "@draft-loop/storage/run-knowledge-store";
import type { PostgresTenantStorage } from "./postgres-storage.js";

export interface PostgresCandidateKnowledgeStoreOptions {
  /** One tenant's open storage. The store borrows it: closing the store leaves it open. */
  readonly storage: PostgresTenantStorage;
  /** Where managed source bytes live, such as the tenant's Cloud Storage prefix. */
  readonly blobs: BlobStoragePort;
  readonly storeId: string;
}

/**
 * Opens one tenant's candidate knowledge store for runs and profile derivations (ADR 0011, D3,
 * D11): records and projections from Postgres, source bytes from blob storage checked against the
 * version's recorded checksum and size.
 */
export async function openPostgresCandidateKnowledgeStore(
  options: PostgresCandidateKnowledgeStoreOptions,
): Promise<CandidateKnowledgeRunStore> {
  const { storage, blobs } = options;
  const descriptor = await storage.getCandidateKnowledgeStore(options.storeId);
  if (descriptor === undefined) {
    throw new StorageValidationError(`candidate knowledge store ${options.storeId} was not found`);
  }
  return {
    descriptor,
    close: async () => undefined,
    getCandidateKnowledgeBaseLifecycleReadiness:
      storage.getCandidateKnowledgeBaseLifecycleReadiness,
    getCandidateKnowledgeSourceSensitivityRules:
      storage.getCandidateKnowledgeSourceSensitivityRules,
    readManagedCandidateKnowledgeSourceVersion: async (knowledgeBaseId, sourceId, versionId) => {
      const managed = await storage.getManagedCandidateKnowledgeSourceVersion(
        knowledgeBaseId,
        sourceId,
        versionId,
      );
      if (managed === undefined) return undefined;
      const { metadata } = managed;
      const bytes = await blobs.get({
        location: managed.location,
        checksum: metadata.checksum,
        sizeBytes: metadata.sizeBytes,
      });
      if (bytes === undefined || bytes.byteLength !== metadata.sizeBytes) {
        throw new StorageValidationError(
          "A managed candidate knowledge source version is missing or does not match its checksum.",
        );
      }
      return Object.freeze({ metadata, bytes });
    },
    getCandidateKnowledgeSource: storage.getCandidateKnowledgeSource,
    // A writer-set kind, such as an approved work-journal note's; other sources are detected.
    listCandidateKnowledgeSourceEvidenceKindOverrides:
      storage.listCandidateKnowledgeSourceEvidenceKindOverrides,
    inspectCandidateKnowledgeLexicalIndex: storage.inspectCandidateKnowledgeLexicalIndex,
    queryCandidateKnowledge: storage.queryCandidateKnowledge,
    rebuildCandidateKnowledgeLexicalIndex: storage.rebuildCandidateKnowledgeLexicalIndex,
  };
}
