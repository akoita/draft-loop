import type { RunHistoryStorage } from "./history.js";
import type { CandidateKnowledgeLexicalStoragePort } from "./retrieval.js";
import type {
  CanonicalCandidateProfileStoragePort,
  OpportunityBriefStoragePort,
  WritingPolicyStoragePort,
} from "./versioned-records.js";
import type { ClosableStoragePort, WorkspaceApplicationsStoragePort } from "./workspace.js";

/**
 * One workspace's history as the application layer opens it: run history, versioned records,
 * applications and retrieval traces. `packages/storage-postgres` implements it.
 */
export type WorkspaceHistoryStorage = RunHistoryStorage &
  OpportunityBriefStoragePort &
  CanonicalCandidateProfileStoragePort &
  WritingPolicyStoragePort &
  WorkspaceApplicationsStoragePort &
  CandidateKnowledgeLexicalStoragePort &
  ClosableStoragePort;
