import { t } from "@lingui/core/macro";
import type { LedgerContradictionsResult } from "./ledger-contradictions-contract.js";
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
  LedgerContradictionsInput,
  LedgerCorrectInput,
  LedgerInput,
  LedgerResult,
} from "./accomplishment-ledger-contract.js";
import type {
  WorkspaceActivityReadInput,
  WorkspaceActivityReadResult,
} from "./activity-feed-contract.js";
import type {
  ApplicationArchiveInput,
  ApplicationChooseRunInput,
  ApplicationCreateInput,
  ApplicationGetInput,
  ApplicationListInput,
  ApplicationListResult,
  ApplicationRecordResult,
  ApplicationRenameInput,
  ApplicationSetLanguageInput,
  ApplicationSetModelsInput,
} from "./application-contract.js";
import type {
  ApplicationFolderCreateInput,
  ApplicationFolderDeleteInput,
  ApplicationFolderDeleteResult,
  ApplicationFolderListInput,
  ApplicationFolderListResult,
  ApplicationFolderRecordResult,
  ApplicationFolderRenameInput,
  ApplicationMoveInput,
} from "./application-folder-contract.js";
import type {
  ApplicationJobCopyInput,
  ApplicationJobInput,
  ApplicationJobReplaceInput,
  ApplicationJobResult,
} from "./application-job-contract.js";
import { bridgeCapabilities } from "./bridge-capabilities.js";
import type {
  KnowledgeEnsureDefaultInput,
  KnowledgeEnsureDefaultResult,
} from "./career-evidence-contract.js";
import type {
  AnnotatedDraftLoadResult,
  AnnotatedDraftPrepareResult,
} from "./cover-letter-annotated-contract.js";
import type {
  CoverLetterCheckInput,
  CoverLetterCheckResult,
} from "./cover-letter-check-contract.js";
import type {
  CoverLetterKitLoadResult,
  CoverLetterKitPrepareResult,
  CoverLetterKitScopeInput,
  OwnCoverLetterDownloadInput,
  OwnCoverLetterDownloadResult,
  OwnCoverLetterSaveInput,
  OwnCoverLetterSaveResult,
} from "./cover-letter-kit-contract.js";
import type {
  FactSuggestionAcceptInput,
  FactSuggestionAcceptResult,
  FactSuggestionListInput,
  FactSuggestionListResult,
  FactSuggestionRejectInput,
  FactSuggestionRejectResult,
} from "./fact-suggestions-contract.js";
import type {
  FactUsageGetInput,
  FactUsageResult,
  FactUsageSetInput,
} from "./fact-usage-contract.js";
import type {
  FindingsReportDownloadInput,
  FindingsReportDownloadResult,
} from "./findings-report-contract.js";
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
import type {
  ModelProfileSupportInput,
  ModelProfileSupportResult,
} from "./model-profile-bridge.js";
import type { JobReadingResult } from "./opportunity-job-reading.js";
import type {
  ReviewedCanonicalCandidateProfileCatalogInput,
  ReviewedCanonicalCandidateProfileCatalogResult,
} from "./profile-catalog.js";
import type {
  ProfileDerivationEstimateInput,
  ProfileDerivationEstimateResult,
} from "./profile-derivation-estimate-contract.js";
import type { ProfileDerivationUsage } from "./profile-derivation-usage.js";
import type {
  ProfileFreshnessInput,
  ProfileFreshnessResult,
} from "./profile-freshness-contract.js";
import type {
  ProjectNameAnswerInput,
  ProjectNameAnswerResult,
  ProjectNamesInput,
  ProjectNamesResult,
} from "./project-names-contract.js";
import type {
  RunRequirementEvidenceInput,
  RunRequirementEvidenceResult,
} from "./run-requirement-evidence-contract.js";
import type { RunTraceInput, RunTraceResult } from "./run-trace-contract.js";
import type { TakenOutInput, TakenOutResult } from "./taken-out-contract.js";
import type {
  TransmissionGrantInput,
  TransmissionGrantResult,
} from "./transmission-grant-contract.js";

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

export { bridgeCapabilities };

export type BridgeCapability = (typeof bridgeCapabilities)[number];

export type {
  LedgerCorrectInput,
  LedgerCorrectionInput,
  LedgerEntryView,
  LedgerFieldView,
  LedgerInput,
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
  ApplicationJobCopyInput,
  ApplicationJobInput,
  ApplicationJobOrigin,
  ApplicationJobReplaceInput,
  ApplicationJobResult,
} from "./application-job-contract.js";
export type {
  CoverLetterCheckInput,
  CoverLetterCheckResult,
  CoverLetterCheckView,
} from "./cover-letter-check-contract.js";
export type {
  FactSuggestionAcceptInput,
  FactSuggestionAcceptItem,
  FactSuggestionAcceptResult,
  FactSuggestionListInput,
  FactSuggestionListResult,
  FactSuggestionRejectInput,
  FactSuggestionRejectResult,
  FactSuggestionView,
} from "./fact-suggestions-contract.js";
export type {
  FactUsageChangeView,
  FactUsageGetInput,
  FactUsageResult,
  FactUsageSetInput,
  FactUsageView,
} from "./fact-usage-contract.js";
export type {
  FindingsReportDownloadInput,
  FindingsReportDownloadResult,
  FindingsReportFormat,
} from "./findings-report-contract.js";
export type {
  ModelProfileSupportInput,
  ModelProfileSupportResult,
} from "./model-profile-bridge.js";
export type {
  ReviewedCanonicalCandidateProfileCatalogInput,
  ReviewedCanonicalCandidateProfileCatalogResult,
  SavedCanonicalCandidateProfileSummary,
} from "./profile-catalog.js";
export type {
  ProfileDerivationEstimateInput,
  ProfileDerivationEstimateResult,
} from "./profile-derivation-estimate-contract.js";
export type {
  ProfileFreshnessInput,
  ProfileFreshnessResult,
  ProfileFreshnessState,
} from "./profile-freshness-contract.js";
export type {
  RunRequirementEvidenceInput,
  RunRequirementEvidenceResult,
  RunRequirementEvidenceView,
} from "./run-requirement-evidence-contract.js";
export type { RunTraceInput, RunTraceResult, RunTraceSpanView } from "./run-trace-contract.js";
export type { TakenOutClaim, TakenOutInput, TakenOutResult } from "./taken-out-contract.js";
export type {
  TransmissionGrantInput,
  TransmissionGrantResult,
} from "./transmission-grant-contract.js";

/**
 * The provider companies a workspace can be configured to use.
 *
 * This is the application's own allowlist, not a preference: the local driver
 * refuses to build an adapter for any other company, so a company outside this
 * list is invalid input rather than an option this host declined to offer.
 */
export const modelCompanies = ["anthropic", "openai", "zai", "google", "mistral", "local"] as const;
export type ModelCompany = (typeof modelCompanies)[number];

/**
 * The companies whose catalogue can be listed.
 *
 * Model discovery follows workspace companies rather than credential hosts:
 * `local` has no credential, Z.ai uses DeepInfra as its credential host, and
 * Google uses the Gemini API key, and Mistral its own key. The list is exactly the set of companies
 * accepted for workspace choices.
 */
export const modelDiscoveryProviders = modelCompanies;
export type ModelDiscoveryProvider = (typeof modelDiscoveryProviders)[number];

export const runStates = [
  "collecting",
  "ingesting",
  "drafting",
  "reviewing",
  "revising",
  "awaiting-approval",
  "approved",
  "exported",
  "paused",
  "provider-error",
  "stopped",
  "budget-exhausted",
] as const;

export type BridgeRunState = (typeof runStates)[number];
export type RunApproval = "pending" | "approved" | "rejected";

export interface KnowledgeStoreListInput {
  readonly storeId: string;
}

export interface KnowledgeCurrentInput {
  readonly workspaceId: string;
}

export interface KnowledgeReadinessInput extends KnowledgeStoreListInput {
  readonly knowledgeBaseId: string;
}

export interface KnowledgeFileImportInput extends KnowledgeReadinessInput {
  /** The native host owns the file picker; no filesystem path crosses this API. */
  readonly selection: "native-dialog";
  readonly displayName?: string;
}

/** Text the person typed or pasted, saved as one plain-text source (#2417). */
export interface KnowledgeTextImportInput extends KnowledgeReadinessInput {
  /** A file-name-safe title; the host adds `.txt`. */
  readonly title: string;
  readonly text: string;
}

export interface KnowledgeSelectionEntry {
  readonly storeId: string;
  readonly knowledgeBaseId: string;
}

export interface KnowledgeSelectionInput {
  readonly workspaceId: string;
  readonly entries: readonly KnowledgeSelectionEntry[];
  /** Explicit approval required when more than one CKB is selected. */
  readonly combinationApproved?: boolean;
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

export interface WritingPolicyReadInput {
  readonly workspaceId: string;
  /** Reads this exact version from the workspace's history; omit for the active policy. */
  readonly checksum?: string;
}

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

export interface WritingPolicySaveInput {
  readonly workspaceId: string;
  /** The whole policy text; it becomes a new immutable version for future runs. */
  readonly content: string;
}

/** The version now active, reported back so the editor shows what was written. */
export interface WritingPolicySaveResult {
  readonly workspaceId: string;
  readonly version: string;
  readonly checksum: string;
}

export interface RunStatusInput {
  readonly workspaceId: string;
  readonly runId?: string;
}

export interface RunStartInput {
  readonly workspaceId: string;
  /** Optional exact reviewed opportunity version to bind to this run. */
  readonly opportunityBrief?: OpportunityBriefSelectionInput;
  /** Optional exact reviewed canonical candidate-profile version to bind to this run. */
  readonly candidateProfile?: CandidateProfileSelectionInput;
  /** Optional exact lowercase SHA-256 writing-policy override identity. */
  readonly writingPolicyOverrideChecksum?: string;
  /** The application the run belongs to; omitted means the default application. */
  readonly applicationId?: string;
}

export interface OpportunityBriefSelectionInput {
  readonly briefId: string;
  readonly version: number;
}

export interface CandidateProfileSelectionInput {
  readonly profileId: string;
  readonly version: number;
}

export interface RunLifecycleInput {
  readonly workspaceId: string;
  readonly runId: string;
}

export interface ReviewLoadInput {
  readonly workspaceId?: string;
  readonly runId?: string;
  /** Scopes the review to one application; omitted means the workspace's latest run. */
  readonly applicationId?: string;
}

export interface ReviewDispatchInput {
  readonly workspaceId: string;
  readonly runId: string;
  readonly action: ReviewAction;
  /** The application a started run belongs to; omitted means the default application. */
  readonly applicationId?: string;
}

export interface ModelsListInput {
  readonly provider: ModelDiscoveryProvider;
  /**
   * Which open workspace names the local server to ask. Only meaningful for
   * `local`; the hosted providers are reached at their own fixed address.
   */
  readonly workspaceId?: string;
  /** Ask the provider again rather than answering from the host's short cache. */
  readonly refresh?: boolean;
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

/**
 * A candidate pairing, asked about before it is committed to.
 *
 * The question this carries -- "would these two count as independent?" -- has
 * exactly one correct answer, and it lives in the domain. The renderer asks
 * rather than works it out, because a surface that recomputes the rule goes on
 * showing the old answer after the rule changes.
 */
export interface ModelsPreviewIndependenceInput {
  readonly author: ModelCandidate;
  readonly critic: ModelCandidate;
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
export const knowledgeFileIntakeOutcomes = ["added", "new-version", "already-present"] as const;
export type KnowledgeFileIntakeOutcome = (typeof knowledgeFileIntakeOutcomes)[number];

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

/**
 * The pairing a workspace is configured with after a change.
 *
 * Reported back rather than assumed, so a renderer shows what was written
 * instead of what it asked for; the two differ whenever the host trimmed,
 * refused, or dropped something. `localEndpoint` is here because "local" is a
 * claim about where candidate material goes, and a surface that says so must be
 * able to name the address.
 */
export interface WorkspaceModelsResult {
  readonly workspaceId: string;
  readonly authorCompany: ModelCompany;
  readonly authorModel: string;
  readonly criticCompany: ModelCompany;
  readonly criticModel: string;
  readonly localEndpoint: string | null;
}

export interface RunStatus {
  readonly workspaceId: string;
  readonly runId: string | null;
  readonly state: BridgeRunState;
  readonly round: number;
  readonly approval: RunApproval;
  /** Safe policy identities recorded with this run, when available. */
  readonly writingPolicy?: RunWritingPolicyProjection | null;
}

export type ReviewStateResult = ReviewScreenState;

/**
 * Renderer-facing opportunity intake descriptors.
 *
 * These descriptors deliberately carry no local path. The renderer can ask
 * the host to open a native picker, but only the host may resolve the selected
 * path and pass it to the application service. URL and pasted material are
 * explicit user inputs; the provider-transmission approval on the enclosing
 * command is a separate gate.
 */
export const opportunitySourceKinds = [
  "approved-url",
  "local-file",
  "pasted-content",
  "candidate-input",
] as const;
export type OpportunitySourceKind = (typeof opportunitySourceKinds)[number];

export const opportunitySourceClassifications = [
  "job-posting",
  "social-announcement",
  "company-context",
] as const;
export type OpportunitySourceClassification = (typeof opportunitySourceClassifications)[number];

export interface OpportunityCreateSourceBase {
  readonly id: string;
  readonly classification: OpportunitySourceClassification;
  readonly capturedAt?: string;
}

export interface OpportunityCreateUrlSource extends OpportunityCreateSourceBase {
  readonly kind: "approved-url";
  readonly url: string;
  readonly approved: true;
}

export interface OpportunityCreateLocalFileSource extends OpportunityCreateSourceBase {
  readonly kind: "local-file";
  /** The native host owns the file picker; no path crosses this API. */
  readonly selection: "native-dialog";
}

/**
 * The workspace's own configured job document. The host resolves and reads it,
 * so the renderer sends and receives no path; the document is the target job
 * posting by definition.
 */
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

export type OpportunityCreateSource =
  | OpportunityCreateUrlSource
  | OpportunityCreateLocalFileSource
  | OpportunityCreateWorkspaceJobDescriptionSource
  | OpportunityCreatePastedSource
  | OpportunityCreateCandidateSource;

export interface OpportunityCreateInput {
  readonly workspaceId: string;
  readonly sources: readonly OpportunityCreateSource[];
  /** Enables provider transmission only when explicitly set to true. */
  readonly providerTransmissionApproved?: boolean;
  /** The application the brief belongs to; omitted means the workspace's default application. */
  readonly applicationId?: string;
}

/** The fixed message a cancelled extraction reports; the renderer shows it as a status, not a failure. */
export const opportunityExtractionCancelledMessage = () =>
  t`Extraction cancelled. No brief was saved.`;

export interface OpportunityGetInput {
  readonly workspaceId: string;
  readonly briefId: string;
  /** Omit to reload the latest durable version. */
  readonly version?: number;
}

export interface OpportunityListInput {
  readonly workspaceId: string;
  readonly briefId: string;
}

/** Asks for the most recent opportunity brief of an application (default: the workspace's). */
export interface OpportunityLatestInput {
  readonly workspaceId: string;
  readonly applicationId?: string;
}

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
  /** The application the brief belongs to; omitted means the workspace's default application. */
  readonly applicationId?: string;
}

export interface OpportunityReviewInput {
  readonly workspaceId: string;
  readonly briefId: string;
  /** The latest version the reviewer read; stale reviews are rejected by the app. */
  readonly expectedVersion: number;
  /** The application the brief belongs to; omitted means the workspace's default application. */
  readonly applicationId?: string;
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

export interface CanonicalCandidateProfileProgressInput {
  readonly workspaceId: string;
  readonly profileId: string;
}

export interface CanonicalCandidateProfileCancelInput {
  readonly workspaceId: string;
  readonly profileId: string;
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

export interface CanonicalCandidateProfileGetInput {
  readonly workspaceId: string;
  readonly profileId: string;
  /** Omit to reload the latest durable version. */
  readonly version?: number;
}

export interface CanonicalCandidateProfileListInput {
  readonly workspaceId: string;
  readonly profileId: string;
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

export interface CanonicalCandidateProfileReviewInput {
  readonly workspaceId: string;
  readonly profileId: string;
  /** The latest draft version the reviewer read; stale reviews are rejected by the app. */
  readonly expectedVersion: number;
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

export interface BridgeCommandInputMap {
  "workspace.configure-models": WorkspaceConfigureModelsInput;
  "writing-policy.read": WritingPolicyReadInput;
  "writing-policy.save": WritingPolicySaveInput;
  "application.list": ApplicationListInput;
  "application.get": ApplicationGetInput;
  "application.job": ApplicationJobInput;
  "application.job-copy": ApplicationJobCopyInput;
  "application.job-replace": ApplicationJobReplaceInput;
  "application.create": ApplicationCreateInput;
  "application.archive": ApplicationArchiveInput;
  "application.rename": ApplicationRenameInput;
  "application.set-models": ApplicationSetModelsInput;
  "application.set-language": ApplicationSetLanguageInput;
  "application.choose-run": ApplicationChooseRunInput;
  "application.move": ApplicationMoveInput;
  "application.check-cover-letter": CoverLetterCheckInput;
  "application-folder.list": ApplicationFolderListInput;
  "application-folder.create": ApplicationFolderCreateInput;
  "application-folder.rename": ApplicationFolderRenameInput;
  "application-folder.delete": ApplicationFolderDeleteInput;
  "fact-usage.get": FactUsageGetInput;
  "fact-usage.set": FactUsageSetInput;
  "fact-suggestions.list": FactSuggestionListInput;
  "fact-suggestions.accept": FactSuggestionAcceptInput;
  "fact-suggestions.reject": FactSuggestionRejectInput;
  "project-names.suggest": ProjectNamesInput;
  "project-names.answer": ProjectNameAnswerInput;
  "ledger.get": LedgerInput;
  "ledger.build": LedgerInput;
  "ledger.correct": LedgerCorrectInput;
  "ledger.contradictions": LedgerContradictionsInput;
  "run.trace": RunTraceInput;
  "run.findings-report": FindingsReportDownloadInput;
  "run.taken-out": TakenOutInput;
  "consent.transmission-grant": TransmissionGrantInput;
  "workspace.activity": WorkspaceActivityReadInput;
  "run.requirement-evidence": RunRequirementEvidenceInput;
  "cover-letter-kit.load": CoverLetterKitScopeInput;
  "cover-letter-kit.prepare": CoverLetterKitScopeInput;
  "cover-letter-kit.save-letter": OwnCoverLetterSaveInput;
  "cover-letter-kit.download-letter": OwnCoverLetterDownloadInput;
  "cover-letter-kit.load-draft": CoverLetterKitScopeInput;
  "cover-letter-kit.prepare-draft": CoverLetterKitScopeInput;
  "knowledge.current": KnowledgeCurrentInput;
  "knowledge.readiness": KnowledgeReadinessInput;
  "knowledge.import-file": KnowledgeFileImportInput;
  "knowledge.import-text": KnowledgeTextImportInput;
  "knowledge.ensure-default": KnowledgeEnsureDefaultInput;
  "knowledge.select": KnowledgeSelectionInput;
  "opportunity.create": OpportunityCreateInput;
  "opportunity.get": OpportunityGetInput;
  "opportunity.list": OpportunityListInput;
  "opportunity.latest": OpportunityLatestInput;
  "opportunity.edit": OpportunityEditInput;
  "opportunity.review": OpportunityReviewInput;
  "profile.derive": CanonicalCandidateProfileDeriveInput;
  "profile.progress": CanonicalCandidateProfileProgressInput;
  "profile.cancel": CanonicalCandidateProfileCancelInput;
  "profile.get": CanonicalCandidateProfileGetInput;
  "profile.list": CanonicalCandidateProfileListInput;
  "profile.freshness": ProfileFreshnessInput;
  "profile.estimate": ProfileDerivationEstimateInput;
  "profile.edit": CanonicalCandidateProfileEditInput;
  "profile.review": CanonicalCandidateProfileReviewInput;
  "profile.catalog": ReviewedCanonicalCandidateProfileCatalogInput;
  "run.status": RunStatusInput;
  "run.start": RunStartInput;
  "run.pause": RunLifecycleInput;
  "run.resume": RunLifecycleInput;
  "run.stop": RunLifecycleInput;
  "review.load": ReviewLoadInput;
  "review.dispatch": ReviewDispatchInput;
  "models.list": ModelsListInput;
  "models.preview-independence": ModelsPreviewIndependenceInput;
  "models.profile-support": ModelProfileSupportInput;
}

export interface BridgeCommandOutputMap {
  "workspace.configure-models": WorkspaceModelsResult;
  "writing-policy.read": WritingPolicyReadResult;
  "writing-policy.save": WritingPolicySaveResult;
  "application.list": ApplicationListResult;
  "application.get": ApplicationRecordResult;
  "application.job": ApplicationJobResult;
  "application.job-copy": ApplicationJobResult;
  "application.job-replace": ApplicationJobResult;
  "application.create": ApplicationRecordResult;
  "application.archive": ApplicationRecordResult;
  "application.rename": ApplicationRecordResult;
  "application.set-models": ApplicationRecordResult;
  "application.set-language": ApplicationRecordResult;
  "application.choose-run": ApplicationRecordResult;
  "application.move": ApplicationRecordResult;
  "application.check-cover-letter": CoverLetterCheckResult;
  "application-folder.list": ApplicationFolderListResult;
  "application-folder.create": ApplicationFolderRecordResult;
  "application-folder.rename": ApplicationFolderRecordResult;
  "application-folder.delete": ApplicationFolderDeleteResult;
  "fact-usage.get": FactUsageResult;
  "fact-usage.set": FactUsageResult;
  "fact-suggestions.list": FactSuggestionListResult;
  "fact-suggestions.accept": FactSuggestionAcceptResult;
  "fact-suggestions.reject": FactSuggestionRejectResult;
  "project-names.suggest": ProjectNamesResult;
  "project-names.answer": ProjectNameAnswerResult;
  "ledger.get": LedgerResult;
  "ledger.build": LedgerResult;
  "ledger.correct": LedgerResult;
  "ledger.contradictions": LedgerContradictionsResult;
  "run.trace": RunTraceResult;
  "run.findings-report": FindingsReportDownloadResult;
  "run.taken-out": TakenOutResult;
  "consent.transmission-grant": TransmissionGrantResult;
  "workspace.activity": WorkspaceActivityReadResult;
  "run.requirement-evidence": RunRequirementEvidenceResult;
  "cover-letter-kit.load": CoverLetterKitLoadResult;
  "cover-letter-kit.prepare": CoverLetterKitPrepareResult;
  "cover-letter-kit.save-letter": OwnCoverLetterSaveResult;
  "cover-letter-kit.download-letter": OwnCoverLetterDownloadResult;
  "cover-letter-kit.load-draft": AnnotatedDraftLoadResult;
  "cover-letter-kit.prepare-draft": AnnotatedDraftPrepareResult;
  "knowledge.current": KnowledgeCurrentResult;
  "knowledge.readiness": KnowledgeReadinessResult;
  "knowledge.import-file": KnowledgeFileImportResult;
  "knowledge.import-text": KnowledgeFileImportResult;
  "knowledge.ensure-default": KnowledgeEnsureDefaultResult;
  "knowledge.select": KnowledgeSelectionResult;
  "opportunity.create": OpportunityRecordResult;
  "opportunity.get": OpportunityRecordResult;
  "opportunity.list": OpportunityListResult;
  "opportunity.latest": OpportunityLatestResult;
  "opportunity.edit": OpportunityRecordResult;
  "opportunity.review": OpportunityRecordResult;
  "profile.derive": CanonicalCandidateProfileRecordResult;
  "profile.progress": CanonicalCandidateProfileProgressResult;
  "profile.cancel": CanonicalCandidateProfileCancelResult;
  "profile.get": CanonicalCandidateProfileRecordResult;
  "profile.list": CanonicalCandidateProfileListResult;
  "profile.freshness": ProfileFreshnessResult;
  "profile.estimate": ProfileDerivationEstimateResult;
  "profile.edit": CanonicalCandidateProfileRecordResult;
  "profile.review": CanonicalCandidateProfileRecordResult;
  "profile.catalog": ReviewedCanonicalCandidateProfileCatalogResult;
  "run.status": RunStatus;
  "run.start": RunStatus;
  "run.pause": RunStatus;
  "run.resume": RunStatus;
  "run.stop": RunStatus;
  "review.load": ReviewStateResult;
  "review.dispatch": ReviewStateResult;
  "models.list": ModelsListResult;
  "models.preview-independence": ModelsPreviewIndependenceResult;
  "models.profile-support": ModelProfileSupportResult;
}

export type BridgeCommandName = keyof BridgeCommandInputMap;

export type BridgeCommand = {
  [Name in BridgeCommandName]: {
    readonly type: Name;
    readonly input: BridgeCommandInputMap[Name];
  };
}[BridgeCommandName];

export type BridgeOutput<Command extends BridgeCommand> = BridgeCommandOutputMap[Command["type"]];

export type BridgeErrorCode =
  | "invalid-input"
  | "capability-unavailable"
  | "permission-denied"
  | "not-found"
  | "operation-failed";

export interface BridgeError {
  readonly code: BridgeErrorCode;
  readonly message: string;
  readonly capability?: BridgeCapability;
}

export type BridgeResult<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly error: BridgeError };

export interface NativeBridge {
  /** Hosts may advertise only capabilities from bridgeCapabilities. */
  readonly capabilities: ReadonlySet<BridgeCapability> | readonly BridgeCapability[];
  readonly invoke: (command: BridgeCommand) => Promise<BridgeResult<unknown>>;
}

export interface CapabilityPort {
  readonly capabilities: readonly BridgeCapability[];
  readonly hasCapability: (capability: BridgeCapability) => boolean;
  readonly execute: <Command extends BridgeCommand>(
    command: Command,
  ) => Promise<BridgeResult<BridgeOutput<Command>>>;
}

const errorMessages = (): Readonly<Record<BridgeErrorCode, string>> => ({
  "invalid-input": t`The desktop command input is invalid.`,
  "capability-unavailable": t`This action is not available in this version of Redakloop.`,
  "permission-denied": t`The desktop host denied this operation.`,
  "not-found": t`The requested desktop resource was not found.`,
  "operation-failed": t`The desktop operation could not be completed.`,
});

export function bridgeError(code: BridgeErrorCode, capability?: BridgeCapability): BridgeError {
  return {
    code,
    message: errorMessages()[code],
    ...(capability === undefined ? {} : { capability }),
  };
}

/**
 * The screens' one way to their host. The host and the screens ship in one bundle and the API
 * checks what it receives and answers, so a command and its value pass through as they are.
 */
export function createCapabilityPort(nativeBridge: NativeBridge): CapabilityPort {
  const advertised = new Set<BridgeCapability>(nativeBridge.capabilities);
  const capabilities = Object.freeze(
    bridgeCapabilities.filter((capability) => advertised.has(capability)),
  );

  return Object.freeze({
    capabilities,
    hasCapability: (capability: BridgeCapability) => advertised.has(capability),
    execute: async <Command extends BridgeCommand>(
      command: Command,
    ): Promise<BridgeResult<BridgeOutput<Command>>> => {
      if (!advertised.has(command.type)) {
        return { ok: false, error: bridgeError("capability-unavailable", command.type) };
      }
      try {
        const response = (await nativeBridge.invoke(command)) as BridgeResult<
          BridgeOutput<Command>
        >;
        return response.ok
          ? response
          : { ok: false, error: { ...response.error, capability: command.type } };
      } catch {
        // A host answers with a refusal instead of throwing; whatever it threw stays off the screen.
        return { ok: false, error: bridgeError("operation-failed", command.type) };
      }
    },
  });
}
