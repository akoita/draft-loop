import type { CandidateEvidenceKind } from "@draft-loop/domain/candidate-evidence-kind";

/**
 * One append-only decision about a source's evidence kind. A `null` kind means
 * the user cleared the override, so the detected kind applies again. Only the
 * decision is stored; detection is deterministic and recomputed on demand.
 */
export interface SourceEvidenceKindOverrideRecord {
  readonly knowledgeBaseId: string;
  readonly sourceId: string;
  readonly sequence: number;
  readonly kind: CandidateEvidenceKind | null;
  readonly createdAt: string;
}

export interface SourceEvidenceKindOverrideInput {
  /** A taxonomy kind to pin, or `null` to clear the override. */
  readonly kind: string | null;
  readonly createdAt: string;
}

/**
 * Overrides are keyed by the logical source, so they survive source refreshes
 * that add new versions.
 */
export interface SourceEvidenceKindStoragePort {
  readonly appendCandidateKnowledgeSourceEvidenceKindOverride: (
    knowledgeBaseId: string,
    sourceId: string,
    input: SourceEvidenceKindOverrideInput,
  ) => Promise<SourceEvidenceKindOverrideRecord>;
  /** The current override per source (latest row wins); cleared sources are absent. */
  readonly listCandidateKnowledgeSourceEvidenceKindOverrides: (
    knowledgeBaseId: string,
  ) => Promise<readonly SourceEvidenceKindOverrideRecord[]>;
}
