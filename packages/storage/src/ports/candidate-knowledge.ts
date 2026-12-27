import type { CandidateKnowledgeBaseState } from "@draft-loop/domain";
import type { SourceEvidenceKindStoragePort } from "../source-evidence-kinds.js";
import type { SourceSensitivityRuleStoragePort } from "../source-sensitivity-rules.js";

export interface CandidateKnowledgeBaseInput {
  readonly id: string;
  readonly displayName: string;
  readonly description?: string;
  readonly isDefault: boolean;
  readonly createdAt: string;
}

export interface CandidateKnowledgeBaseRecord {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly state: CandidateKnowledgeBaseState;
  readonly isDefault: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
}

export type CandidateKnowledgeSourceKind = "file" | "url";

export interface CandidateKnowledgeSourceInput {
  readonly id: string;
  readonly knowledgeBaseId: string;
  readonly kind: CandidateKnowledgeSourceKind;
  readonly displayName: string;
  readonly createdAt: string;
}

export type CandidateKnowledgeSourceRecord = CandidateKnowledgeSourceInput;

/** Sensitive local-only state remembered for a successfully managed file import. */

export interface CandidateKnowledgeSourceVersionInput {
  readonly id: string;
  readonly mediaType: string;
  readonly checksum: string;
  readonly sizeBytes: number;
  readonly createdAt: string;
}

export interface CandidateKnowledgeSourceVersionRecord
  extends CandidateKnowledgeSourceVersionInput {
  readonly sourceId: string;
  readonly version: number;
  readonly parentVersionId: string | null;
}

export type CandidateKnowledgeSourceRefreshObservationStatus =
  | "current"
  | "changed"
  | "missing"
  | "inaccessible"
  | "unbound";

export type CandidateKnowledgeSourceLifecycleBlockerReason =
  | "knowledge-base-archived"
  | "source-retired"
  | "latest-version-unmanaged"
  | "source-origin-unbound"
  | "directory-origin-conflict"
  | "refresh-stale"
  | "refresh-changed"
  | "refresh-missing"
  | "refresh-inaccessible"
  | "refresh-unbound";
export type CandidateKnowledgeSourceLifecycleReadinessStatus = "ready" | "blocked";

export interface CandidateKnowledgeSourceLifecycleObservationRevision {
  readonly observedVersionId: string;
  readonly status: CandidateKnowledgeSourceRefreshObservationStatus;
  readonly checkedAt: string;
  readonly lastRefreshedVersionId: string | null;
  readonly lastRefreshedAt: string | null;
  readonly stale: boolean;
}

export interface CandidateKnowledgeSourceLifecycleRetirementRevision {
  readonly retiredAt: string;
  readonly reason: "user-requested";
}

export interface CandidateKnowledgeSourceLifecycleDirectoryRevision {
  readonly directoryId: string;
  readonly rootRevision: number;
  readonly rootBoundAt: string;
  readonly memberRevision: number;
  readonly memberBoundAt: string;
}

export interface CandidateKnowledgeSourceLifecycleRevision {
  readonly knowledgeBaseState: CandidateKnowledgeBaseState;
  readonly knowledgeBaseArchivedAt: string | null;
  readonly versionId: string;
  readonly version: number;
  readonly createdAt: string;
  readonly managed: boolean;
  readonly originBoundAt: string | null;
  readonly observation: CandidateKnowledgeSourceLifecycleObservationRevision | null;
  readonly retirement: CandidateKnowledgeSourceLifecycleRetirementRevision | null;
  readonly provenanceFetchedAt: string | null;
  readonly directory: CandidateKnowledgeSourceLifecycleDirectoryRevision | null;
}

export interface CandidateKnowledgeSourceLifecycleReadinessRecord {
  readonly sourceId: string;
  readonly latestVersionId: string;
  readonly status: CandidateKnowledgeSourceLifecycleReadinessStatus;
  readonly reasons: readonly CandidateKnowledgeSourceLifecycleBlockerReason[];
  readonly lifecycleRevision: CandidateKnowledgeSourceLifecycleRevision;
}

export interface CandidateKnowledgeBaseLifecycleReadinessRecord {
  readonly knowledgeBaseId: string;
  readonly state: CandidateKnowledgeBaseState;
  readonly archivedAt: string | null;
  readonly sources: readonly CandidateKnowledgeSourceLifecycleReadinessRecord[];
}

export interface CandidateKnowledgeSourceVersionWriteResult {
  readonly source: CandidateKnowledgeSourceRecord;
  readonly version: CandidateKnowledgeSourceVersionRecord;
  readonly created: boolean;
}

export interface ManagedCandidateKnowledgeSourceVersionRecord
  extends CandidateKnowledgeSourceVersionRecord {
  readonly knowledgeBaseId: string;
  readonly kind: CandidateKnowledgeSourceKind;
}

export interface CandidateKnowledgeBaseStoragePort
  extends SourceSensitivityRuleStoragePort,
    SourceEvidenceKindStoragePort {
  readonly ensureDefaultCandidateKnowledgeBase: (
    input: Omit<CandidateKnowledgeBaseInput, "isDefault">,
  ) => Promise<CandidateKnowledgeBaseRecord>;
  readonly createCandidateKnowledgeBase: (
    input: CandidateKnowledgeBaseInput,
  ) => Promise<CandidateKnowledgeBaseRecord>;
  readonly getCandidateKnowledgeBase: (
    id: string,
  ) => Promise<CandidateKnowledgeBaseRecord | undefined>;
  readonly listCandidateKnowledgeBases: () => Promise<readonly CandidateKnowledgeBaseRecord[]>;
  readonly createCandidateKnowledgeSource: (
    source: CandidateKnowledgeSourceInput,
    initialVersion: CandidateKnowledgeSourceVersionInput,
  ) => Promise<CandidateKnowledgeSourceVersionWriteResult>;
  readonly appendCandidateKnowledgeSourceVersion: (
    knowledgeBaseId: string,
    sourceId: string,
    version: CandidateKnowledgeSourceVersionInput,
  ) => Promise<CandidateKnowledgeSourceVersionWriteResult>;
  readonly getCandidateKnowledgeSource: (
    knowledgeBaseId: string,
    sourceId: string,
  ) => Promise<CandidateKnowledgeSourceRecord | undefined>;
  readonly listCandidateKnowledgeSources: (
    knowledgeBaseId: string,
  ) => Promise<readonly CandidateKnowledgeSourceRecord[]>;
  readonly listCandidateKnowledgeSourceVersions: (
    knowledgeBaseId: string,
    sourceId: string,
  ) => Promise<readonly CandidateKnowledgeSourceVersionRecord[]>;
  readonly getCandidateKnowledgeBaseLifecycleReadiness: (
    knowledgeBaseId: string,
  ) => Promise<CandidateKnowledgeBaseLifecycleReadinessRecord | undefined>;
}
