/**
 * Bridge contract for a run's requirement evidence (#3011, #2984): each job requirement of the run
 * with the evidence chunks that may support it, best first. It names sources and line ranges but
 * never quotes evidence, and it carries grades without the grader's reasons. A host without the
 * read leaves the capability out, and Run details then shows no section.
 */

export type RequirementEvidenceOrigin = "semantic" | "keyword" | "both";
export type RequirementEvidenceGrade = "supports" | "partly-supports" | "does-not-support";

export interface RequirementEvidenceCandidateView {
  readonly chunkId: string;
  readonly origin: RequirementEvidenceOrigin;
  /** Similarity by meaning, from -1 to 1; absent for a keyword-only candidate. */
  readonly score?: number;
  /** The source's name; absent for a run recorded before sources were named. */
  readonly source?: string;
  readonly lineStart?: number;
  readonly lineEnd?: number;
  readonly grade?: RequirementEvidenceGrade;
}

export interface RequirementEvidenceRequirementView {
  readonly requirementId: string;
  /** The requirement's text from the run's job, when the run recorded it. */
  readonly text?: string;
  readonly candidates: readonly RequirementEvidenceCandidateView[];
}

export interface RunRequirementEvidenceView {
  readonly runId: string;
  /** `semantic` when the local model ranked by meaning, `keyword` otherwise. */
  readonly mode: "semantic" | "keyword";
  /** Why the map is keyword-only: no-model, uncalibrated-model or embedding-failed. */
  readonly reason?: string;
  readonly modelId?: string;
  readonly chunkCount: number;
  /** `graded` or `failed` when the run graded the map; absent when it did not. */
  readonly grading?: "graded" | "failed";
  readonly requirements: readonly RequirementEvidenceRequirementView[];
}

export interface RunRequirementEvidenceInput {
  readonly workspaceId: string;
  readonly runId: string;
}

export interface RunRequirementEvidenceResult {
  readonly workspaceId: string;
  readonly runId: string;
  /** Null when the run recorded no map, as a run without requirements does. */
  readonly evidence: RunRequirementEvidenceView | null;
}
