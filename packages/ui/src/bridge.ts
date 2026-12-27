import { t } from "@lingui/core/macro";
/**
 * Renderer-safe contracts for the desktop capability boundary.
 *
 * This module deliberately contains no filesystem, shell, provider SDK, or
 * credential implementation. A packaged host can implement NativeBridge
 * behind this contract; the renderer only receives bounded, serializable
 * projections.
 */

import type {
  CanonicalCandidateProfileFactCategory,
  CanonicalCandidateProfileIssueCode,
  CanonicalCandidateProfileIssueSeverity,
  CanonicalCandidateProfileIssueStatus,
  CanonicalCandidateProfileProvenanceKind,
  CanonicalCandidateProfileStatus,
} from "@draft-loop/domain";
import type {
  OpportunityBriefSelection,
  PendingWritingPolicyOverride,
  ReviewAction,
  ReviewScreenState,
  RunWritingPolicyProjection,
  WritingPolicyIdentity,
  WritingPolicyLineage,
  WritingPolicyVersionMetadata,
} from "./model.js";
import type { JobReadingResult } from "./opportunity-job-reading.js";
import type { ProfileDerivationUsage } from "./profile-derivation-usage.js";

export type {
  LedgerCorrectionInput,
  LedgerEntryView,
  LedgerFieldView,
  LedgerPatternView,
  LedgerResult,
  LedgerScreenView,
} from "./accomplishment-ledger-contract.js";
export type {
  ApplicationFolderCreateInput,
  ApplicationFolderDeleteInput,
  ApplicationFolderDeleteResult,
  ApplicationFolderListInput,
  ApplicationFolderListResult,
  ApplicationFolderRecordResult,
  ApplicationFolderRenameInput,
  ApplicationFolderView,
  ApplicationMoveInput,
} from "./application-folder-contract.js";
export type {
  ApplicationJobOrigin,
  ApplicationJobResult,
} from "./application-job-contract.js";
export type {
  CoverLetterCheckInput,
  CoverLetterCheckView,
} from "./cover-letter-check-contract.js";
export type {
  FactSuggestionAcceptItem,
  FactSuggestionAcceptResult,
  FactSuggestionListResult,
  FactSuggestionView,
} from "./fact-suggestions-contract.js";
export type {
  FactUsageChangeView,
  FactUsageView,
} from "./fact-usage-contract.js";
export type { FindingsReportFormat } from "./findings-report-contract.js";
export type { ModelProfileSupportResult } from "./model-profile-bridge.js";
export type {
  ReviewedCanonicalCandidateProfileCatalogResult,
  SavedCanonicalCandidateProfileSummary,
} from "./profile-catalog.js";
export type {
  ProfileDerivationEstimateInput,
  ProfileDerivationEstimateResult,
} from "./profile-derivation-estimate-contract.js";
export type {
  ProfileFreshnessResult,
  ProfileFreshnessState,
} from "./profile-freshness-contract.js";
export type { RunRequirementEvidenceView } from "./run-requirement-evidence-contract.js";
export type { RunTraceResult, RunTraceSpanView } from "./run-trace-contract.js";
export type { TakenOutClaim, TakenOutResult } from "./taken-out-contract.js";
export type { TransmissionGrantResult } from "./transmission-grant-contract.js";
// Re-export the safe policy vocabulary from the bridge so consumers that only
// depend on renderer contracts do not need to import the model module.
export type {
  OpportunityBriefSelection,
  PendingWritingPolicyOverride,
  RunWritingPolicyProjection,
  WritingPolicyIdentity,
  WritingPolicyLineage,
  WritingPolicyVersionMetadata,
};

/**
 * The provider companies a workspace can be configured to use.
 *
 * This is the application's own allowlist, not a preference: the local driver
 * refuses to build an adapter for any other company, so a company outside this
 * list is invalid input rather than an option this host declined to offer.
 */
export const modelCompanies = ["anthropic", "openai", "zai", "google", "mistral", "local"] as const;
export type ModelCompany = (typeof modelCompanies)[number];

/** The companies whose catalogue can be listed: the ones a workspace can choose. */
export type ModelDiscoveryProvider = ModelCompany;

export interface KnowledgeSelectionEntry {
  readonly storeId: string;
  readonly knowledgeBaseId: string;
}

/**
 * The models an already-created workspace should use from its next run.
 *
 * Unlike `WorkspaceCreateInput` the pairing is required in full, because the
 * host replaces the configuration whole rather than merging it. An omitted
 * lineage or rationale means "this pairing has none": a rationale justifies one
 * specific pairing, so letting one survive a change of models would leave a
 * justification standing for a choice nobody made. A renderer that wants to
 * change one side still sends both, which is also what the person is looking at.
 */
export interface WorkspaceConfigureModelsInput {
  readonly workspaceId: string;
  readonly authorCompany: ModelCompany;
  readonly authorModel: string;
  readonly criticCompany: ModelCompany;
  readonly criticModel: string;
  /** The weights the author descends from; the domain derives one when absent. */
  readonly authorLineage?: string;
  /** The weights the critic descends from, on the same terms. */
  readonly criticLineage?: string;
  /** Loopback base URL of the model server used when a company is `local`. */
  readonly localEndpoint?: string;
  /** Why one lineage on both sides is acceptable for this pairing. */
  readonly independenceOverrideRationale?: string;
}

/** The largest policy text the application accepts: 64 KiB. */
export const maximumWritingPolicyContentBytes = 64 * 1024;

/**
 * The policy text the editor starts from.
 *
 * `isDefaultTemplate` is true when the workspace has no policy yet and the text
 * is the starting template; `version` and `checksum` are then null because
 * nothing has been saved.
 */
export interface WritingPolicyReadResult {
  readonly workspaceId: string;
  readonly content: string;
  readonly version: string | null;
  readonly checksum: string | null;
  readonly isDefaultTemplate: boolean;
}

export interface RunStatusInput {
  readonly workspaceId: string;
  readonly runId?: string;
}

/**
 * A model someone is considering, before any workspace has been created.
 *
 * The company is a bounded label rather than one of `modelCompanies`, because
 * the question asked of it is about weights and not about configuration: a
 * reseller's namespace such as `bedrock` names a route to a model this
 * workspace could reach another way, and answering "these are the same
 * weights" for that pairing is the whole point. Refusing to answer would leave
 * the question to be worked out somewhere with no right to it.
 */
export interface ModelCandidate {
  readonly company: string;
  readonly modelId: string;
  /**
   * The operator's own claim about the weights. Present only when they made
   * one; absent lets the derivation speak.
   */
  readonly lineage?: string;
}

export interface KnowledgeBaseSummary {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly state: "active" | "archived";
  readonly isDefault: boolean;
}

export interface KnowledgeStoreResult {
  readonly storeId: string;
  readonly knowledgeBases: readonly KnowledgeBaseSummary[];
}

/**
 * The knowledge store a workspace has saved, reopened without a file dialog.
 *
 * `store` is null when nothing is saved or the saved store could not be opened;
 * `unavailable` marks the second case so the renderer can tell the user to open
 * the store again. No filesystem path ever appears here.
 */
export interface KnowledgeCurrentResult {
  readonly store: KnowledgeStoreResult | null;
  readonly selectedKnowledgeBaseIds: readonly string[];
  readonly unavailable?: true;
}

export interface KnowledgeReadinessResult {
  readonly storeId: string;
  readonly knowledgeBaseId: string;
  readonly state: "active" | "archived";
  readonly sourceCount: number;
  readonly readyCount: number;
  readonly blockedCount: number;
  readonly blockerReasons: readonly string[];
}

/**
 * What adding a file did to the knowledge base: made a new source, appended a new version to the
 * source the file came from, or found the same content already held and wrote nothing.
 */
export type KnowledgeFileIntakeOutcome = "added" | "new-version" | "already-present";

export interface KnowledgeFileImportResult {
  readonly storeId: string;
  readonly knowledgeBaseId: string;
  readonly sourceId: string;
  readonly kind: "file";
  readonly versionId: string;
  readonly version: number;
  readonly created: boolean;
  /** Absent from hosts that predate duplicate detection; `created` then tells new from reused. */
  readonly outcome?: KnowledgeFileIntakeOutcome;
}

export interface KnowledgeSelectionResult {
  readonly workspaceId: string;
  readonly entries: readonly KnowledgeSelectionEntry[];
}

export type OpportunitySourceKind =
  | "approved-url"
  | "local-file"
  | "pasted-content"
  | "candidate-input";

export type OpportunitySourceClassification =
  | "job-posting"
  | "social-announcement"
  | "company-context";

export interface OpportunityCreateSourceBase {
  readonly id: string;
  readonly classification: OpportunitySourceClassification;
  readonly capturedAt?: string;
}

/** The application's own job: its pasted text, or the job page the person approved with it. */
export interface OpportunityCreateWorkspaceJobDescriptionSource {
  readonly id: string;
  readonly kind: "workspace-job-description";
  readonly classification: "job-posting";
  readonly capturedAt?: string;
}

export interface OpportunityCreatePastedSource extends OpportunityCreateSourceBase {
  readonly kind: "pasted-content";
  readonly content: string;
}

export interface OpportunityCandidateInstructionsInput {
  readonly tone?: string;
  readonly applicationGoal?: string;
  readonly forbiddenLanguage?: readonly string[];
  readonly focusAreas?: readonly string[];
}

export interface OpportunityCreateCandidateSource {
  readonly id: string;
  readonly kind: "candidate-input";
  readonly classification: "candidate-instruction";
  readonly capturedAt?: string;
  readonly content: string;
  readonly instructions?: OpportunityCandidateInstructionsInput;
}

/** What requirements are read from. A page address comes only with the application, never here. */
export type OpportunityCreateSource =
  | OpportunityCreateWorkspaceJobDescriptionSource
  | OpportunityCreatePastedSource
  | OpportunityCreateCandidateSource;

export interface OpportunityCreateInput {
  readonly workspaceId: string;
  readonly sources: readonly OpportunityCreateSource[];
}

/** The fixed message a cancelled extraction reports; the renderer shows it as a status, not a failure. */
export const opportunityExtractionCancelledMessage = () =>
  t`Extraction cancelled. No brief was saved.`;

export interface OpportunitySourcedTextInput {
  readonly value: string;
  readonly sourceIds: readonly string[];
}

export interface OpportunityResponsibilityInput {
  readonly id: string;
  readonly text: string;
  readonly sourceIds: readonly string[];
  /** Verbatim job-text quotation the entry came from; kept when a reviewer edits the entry. */
  readonly excerpt?: string;
}

export interface OpportunityRequirementInput {
  readonly id: string;
  readonly text: string;
  readonly sourceIds: readonly string[];
  readonly priority: "critical" | "high" | "medium" | "low";
  /** Verbatim job-text quotation the entry came from; kept when a reviewer edits the entry. */
  readonly excerpt?: string;
}

export interface OpportunityPriorityInput {
  readonly id: string;
  readonly text: string;
  readonly sourceIds: readonly string[];
}

export interface OpportunityCandidateInstructionsPatch {
  readonly tone: OpportunitySourcedTextInput | null;
  readonly applicationGoal: OpportunitySourcedTextInput | null;
  readonly forbiddenLanguage: readonly OpportunitySourcedTextInput[];
  readonly focusAreas: readonly OpportunitySourcedTextInput[];
}

export interface OpportunityIssueInput {
  readonly id: string;
  readonly code:
    | "inaccessible-source"
    | "unsupported-source"
    | "fetch-failure"
    | "extraction-failure"
    | "duplicate-source"
    | "contradiction"
    | "stale-source"
    | "partial-fetch";
  readonly status: "open" | "acknowledged" | "resolved";
  readonly severity: "error" | "warning";
  readonly message: string;
  readonly sourceIds: readonly string[];
}

export interface OpportunityEditPatch {
  /**
   * An employer the candidate typed in for a brief that names none. The application records it as
   * a candidate-provided fact, never as something the job posting says.
   */
  readonly candidateEmployer?: string;
  readonly role?: OpportunitySourcedTextInput | null;
  readonly employer?: OpportunitySourcedTextInput | null;
  readonly responsibilities?: readonly OpportunityResponsibilityInput[];
  readonly requirements?: readonly OpportunityRequirementInput[];
  readonly priorities?: readonly OpportunityPriorityInput[];
  readonly candidateInstructions?: OpportunityCandidateInstructionsPatch;
  readonly issues?: readonly OpportunityIssueInput[];
  /** The brief's job reading with the person's corrections, such as a sentence's class. */
  readonly jobReading?: JobReadingResult;
}

export interface OpportunityEditInput {
  readonly workspaceId: string;
  readonly briefId: string;
  /** The latest version the editor read; stale writes are rejected by the app. */
  readonly expectedVersion: number;
  readonly patch: OpportunityEditPatch;
}

export interface OpportunitySourceResult {
  readonly id: string;
  readonly kind: OpportunitySourceKind;
  readonly classification:
    | OpportunitySourceClassification
    | "candidate-instruction"
    | "candidate-provided-fact";
  readonly status: "available" | "inaccessible" | "unsupported" | "failed" | "partial" | "stale";
  readonly checksum: string | null;
  readonly capturedAt: string;
  /** Set when the job text was read from the page's JobPosting data, not its visible text. */
  readonly textOrigin?: "job-posting-json-ld";
}

export interface OpportunitySourcedTextResult {
  readonly value: string;
  readonly sourceIds: readonly string[];
}

export interface OpportunityResponsibilityResult {
  readonly id: string;
  readonly text: string;
  readonly sourceIds: readonly string[];
  /** Verbatim job-text quotation verified against the cited sources, when one was found. */
  readonly excerpt?: string;
}

export interface OpportunityRequirementResult {
  readonly id: string;
  readonly text: string;
  readonly sourceIds: readonly string[];
  readonly priority: "critical" | "high" | "medium" | "low";
  /** Verbatim job-text quotation verified against the cited sources, when one was found. */
  readonly excerpt?: string;
}

export interface OpportunityPriorityResult {
  readonly id: string;
  readonly text: string;
  readonly sourceIds: readonly string[];
}

export interface OpportunityCandidateInstructionsResult {
  readonly tone: OpportunitySourcedTextResult | null;
  readonly applicationGoal: OpportunitySourcedTextResult | null;
  readonly forbiddenLanguage: readonly OpportunitySourcedTextResult[];
  readonly focusAreas: readonly OpportunitySourcedTextResult[];
}

export interface OpportunityIssueResult {
  readonly id: string;
  readonly code: OpportunityIssueInput["code"];
  readonly status: OpportunityIssueInput["status"];
  readonly severity: OpportunityIssueInput["severity"];
  readonly message: string;
  readonly sourceIds: readonly string[];
}

export interface OpportunityRecordResult {
  readonly workspaceId: string;
  readonly briefId: string;
  readonly version: number;
  readonly priorVersion: number | null;
  readonly status: "draft" | "reviewed";
  readonly createdAt: string;
  readonly reviewedAt: string | null;
  /** Durable record checksum; source checksums live on each safe source entry. */
  readonly checksum: string | null;
  readonly sources: readonly OpportunitySourceResult[];
  readonly role: OpportunitySourcedTextResult | null;
  readonly employer: OpportunitySourcedTextResult | null;
  readonly responsibilities: readonly OpportunityResponsibilityResult[];
  readonly requirements: readonly OpportunityRequirementResult[];
  readonly priorities: readonly OpportunityPriorityResult[];
  readonly candidateInstructions: OpportunityCandidateInstructionsResult;
  readonly issues: readonly OpportunityIssueResult[];
  /** The service's own extraction of this version, as on `OpportunityLatestBrief`. */
  readonly extraction?: "pending" | "failed" | "limited";
  /** How the brief read the whole posting; absent from a brief without a reading. */
  readonly jobReading?: JobReadingResult;
}

export interface OpportunityListResult {
  readonly workspaceId: string;
  readonly briefId: string;
  readonly versions: readonly OpportunityRecordResult[];
}

/** Content-free pointer to the workspace's latest brief version; `null` when there is none. */
export interface OpportunityLatestBrief {
  readonly workspaceId: string;
  readonly briefId: string;
  readonly version: number;
  readonly status: "draft" | "reviewed";
  readonly requirementCount: number;
  readonly criticalCount: number;
  /**
   * The responsibilities a run checks next to the requirements, as coverage counts them. Relevance
   * is scored on the requirements alone. Absent from a host that predates the count.
   */
  readonly responsibilityCount?: number;
  /**
   * The service's own extraction of this version, as the hosted worker runs it: pending while it
   * waits or runs, failed after its retries, limited when the day's allowance for reading job ads
   * left the first draft for the person. Absent when none is outstanding, as on the desktop.
   */
  readonly extraction?: "pending" | "failed" | "limited";
}

export type OpportunityLatestResult = OpportunityLatestBrief | null;

export interface CanonicalCandidateProfileDeriveInput {
  readonly workspaceId: string;
  readonly profileId: string;
  /** Enables provider transmission only when explicitly set to true. */
  readonly providerTransmissionApproved?: boolean;
  /** Extract every source again instead of only new or changed ones. */
  readonly fullExtraction?: boolean;
}

/** The fixed message a cancelled generation reports; the renderer shows it as a status, not a failure. */
export const canonicalCandidateProfileGenerationCancelledMessage = () =>
  t`Profile generation was cancelled. No facts were saved.`;

/** Counts are present only once the running generation has reported them. */
export interface CanonicalCandidateProfileProgressResult {
  readonly active: boolean;
  /** True while a host that queues generations has not started this one yet. */
  readonly queued?: boolean;
  readonly completedCalls?: number;
  readonly plannedCalls?: number;
}

export interface CanonicalCandidateProfileCancelResult {
  readonly cancelled: boolean;
}

export interface CanonicalCandidateProfileProvenanceReferenceInput {
  readonly storeId: string;
  readonly knowledgeBaseId: string;
  readonly sourceId: string;
  readonly versionId: string;
  readonly kind: CanonicalCandidateProfileProvenanceKind;
}

/** Fact provenance also carries the exact source quote; issue references never do. */
export interface CanonicalCandidateProfileFactProvenanceReferenceInput
  extends CanonicalCandidateProfileProvenanceReferenceInput {
  readonly quote?: string;
}

export interface CanonicalCandidateProfileFactInput {
  readonly id: string;
  readonly category: CanonicalCandidateProfileFactCategory;
  readonly subjectId?: string;
  readonly field: string;
  readonly value: string;
  readonly provenance: readonly CanonicalCandidateProfileFactProvenanceReferenceInput[];
}

export interface CanonicalCandidateProfileIssuePatchInput {
  readonly id: string;
  readonly code: CanonicalCandidateProfileIssueCode;
  readonly severity: CanonicalCandidateProfileIssueSeverity;
  readonly status: CanonicalCandidateProfileIssueStatus;
  readonly message: string;
  readonly factIds?: readonly string[];
  readonly sourceRefs?: readonly CanonicalCandidateProfileProvenanceReferenceInput[];
}

export interface CanonicalCandidateProfileEditPatchInput {
  readonly facts?: readonly CanonicalCandidateProfileFactInput[];
  readonly issues?: readonly CanonicalCandidateProfileIssuePatchInput[];
}

export interface CanonicalCandidateProfileEditInput {
  readonly workspaceId: string;
  readonly profileId: string;
  /** The latest version the editor read; stale writes are rejected by the app. */
  readonly expectedVersion: number;
  readonly patch: CanonicalCandidateProfileEditPatchInput;
}

export interface CanonicalCandidateProfileProvenanceReferenceResult {
  readonly storeId: string;
  readonly knowledgeBaseId: string;
  readonly sourceId: string;
  readonly versionId: string;
  readonly kind: CanonicalCandidateProfileProvenanceKind;
}

/** Fact provenance also carries the exact source quote; issue references never do. */
export interface CanonicalCandidateProfileFactProvenanceReferenceResult
  extends CanonicalCandidateProfileProvenanceReferenceResult {
  readonly quote?: string;
}

export interface CanonicalCandidateProfileFactResult {
  readonly id: string;
  readonly category: CanonicalCandidateProfileFactCategory;
  readonly subjectId?: string;
  readonly field: string;
  readonly value: string;
  readonly provenance: readonly CanonicalCandidateProfileFactProvenanceReferenceResult[];
}

export interface CanonicalCandidateProfileIssueResult {
  readonly id: string;
  readonly code: CanonicalCandidateProfileIssueCode;
  readonly severity: CanonicalCandidateProfileIssueSeverity;
  readonly status: CanonicalCandidateProfileIssueStatus;
  readonly message: string;
  readonly factIds: readonly string[];
  readonly sourceRefs: readonly CanonicalCandidateProfileProvenanceReferenceResult[];
}

export interface CanonicalCandidateProfileRecordResult {
  readonly workspaceId: string;
  readonly profileId: string;
  readonly version: number;
  readonly parentVersion: number | null;
  readonly status: CanonicalCandidateProfileStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly reviewedAt: string | null;
  readonly checksum: string;
  readonly facts: readonly CanonicalCandidateProfileFactResult[];
  readonly issues: readonly CanonicalCandidateProfileIssueResult[];
  /** Present on a freshly derived version: source versions whose facts were reused. */
  readonly reusedSourceCount?: number;
  /** Present on a freshly derived version: source versions sent for extraction. */
  readonly extractedSourceCount?: number;
  /** Present on a freshly derived version when the host metered its model calls (#2815). */
  readonly derivationUsage?: ProfileDerivationUsage;
}

export interface CanonicalCandidateProfileListResult {
  readonly workspaceId: string;
  readonly profileId: string;
  readonly versions: readonly CanonicalCandidateProfileRecordResult[];
}

/**
 * A model id the provider says the configured credential can reach.
 *
 * Ids only. Display names and pricing are not carried: neither is needed to
 * name a model correctly, and every extra field is another string from a
 * provider that this boundary would have to police.
 */
export interface DiscoveredModelSummary {
  readonly id: string;
}

export interface ModelsListResult {
  readonly provider: ModelDiscoveryProvider;
  readonly models: readonly DiscoveredModelSummary[];
  /** Whether the provider had more to report than this list carries. */
  readonly truncated: boolean;
  /** Whether the host asked the provider or answered from its short cache. */
  readonly source: "live" | "cache";
  /** When the underlying provider call happened, so a cached list can say so. */
  readonly retrievedAt: string;
}

/**
 * What a candidate pairing would record about independence.
 *
 * The field names are those of `IndependentReviewView` on purpose: the words a
 * person reads while choosing models are the words they will read again at the
 * approval gate, and the answer behind both is derived in one place.
 */
export interface ModelsPreviewIndependenceResult {
  readonly authorLineage: string;
  readonly criticLineage: string;
  readonly lineagesDistinct: boolean;
}

export type BridgeErrorCode =
  | "invalid-input"
  | "capability-unavailable"
  | "permission-denied"
  | "not-found"
  | "operation-failed";
