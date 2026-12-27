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
  ModelProfileRouteSupport,
  RunProviderAuthModeConfiguration,
} from "@draft-loop/application/model-profile-selection";
import type { ApiInput, ApiSchemas } from "@draft-loop/client-core/api-client";
import type {
  OpportunityBriefSelection,
  PendingWritingPolicyOverride,
  RunWritingPolicyProjection,
  WritingPolicyIdentity,
  WritingPolicyLineage,
  WritingPolicyVersionMetadata,
} from "./model.js";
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
  ApplicationFolderDeleteResult,
  ApplicationFolderView,
} from "./application-folder-contract.js";
export type {
  ApplicationJobOrigin,
  ApplicationJobResult,
} from "./application-job-contract.js";
export type { CoverLetterCheckView } from "./cover-letter-check-contract.js";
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
export type {
  ReviewedCanonicalCandidateProfileCatalogResult,
  SavedCanonicalCandidateProfileSummary,
} from "./profile-catalog.js";
export type { RunRequirementEvidenceView } from "./run-requirement-evidence-contract.js";
export type { RunTraceSpanView } from "./run-trace-contract.js";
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

export interface ModelProfileSupportResult {
  readonly workspaceId: string;
  readonly authModes: RunProviderAuthModeConfiguration;
  readonly profiles: readonly ModelProfileRouteSupport[];
  /** The presets the host offers; without them, all but the testing-only ones (#4117). */
  readonly presetIds?: readonly string[];
}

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

type OpportunityBriefView = ApiSchemas["Opportunity"]["brief"];

/** The brief fields a person may replace, as the API takes them. */
export type OpportunityEditPatch =
  ApiInput<"PATCH /v1/workspaces/{workspaceId}/opportunities/{briefId}">["body"]["patch"];

export interface OpportunityEditInput {
  readonly workspaceId: string;
  readonly briefId: string;
  /** The latest version the editor read; stale writes are rejected by the app. */
  readonly expectedVersion: number;
  readonly patch: OpportunityEditPatch;
}

type OpportunitySourceView = OpportunityBriefView["sources"][number];

export interface OpportunitySourceResult
  extends Pick<OpportunitySourceView, "id" | "classification" | "status"> {
  readonly kind: OpportunitySourceView["provenance"]["kind"];
  readonly checksum: string | null;
  readonly capturedAt: string;
  /** Set when the job text was read from the page's JobPosting data, not its visible text. */
  readonly textOrigin?: "job-posting-json-ld";
}
export type OpportunityRequirementResult = OpportunityBriefView["requirements"][number];
export type OpportunityIssueResult = OpportunityBriefView["issues"][number];

/** A saved brief version as the screens hold it: the API's brief with its sources flattened. */
export interface OpportunityRecordResult
  extends Pick<
      OpportunityBriefView,
      | "version"
      | "priorVersion"
      | "status"
      | "createdAt"
      | "reviewedAt"
      | "role"
      | "employer"
      | "responsibilities"
      | "requirements"
      | "priorities"
      | "candidateInstructions"
      | "issues"
      | "jobReading"
    >,
    Pick<ApiSchemas["Opportunity"], "workspaceId" | "extraction"> {
  readonly briefId: string;
  /** Durable record checksum; source checksums live on each source entry. */
  readonly checksum: string | null;
  readonly sources: readonly OpportunitySourceResult[];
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

type CareerProfileView = ApiSchemas["CareerProfile"]["profile"];

/** Whether the reviewed career profile is current with the career evidence: a state and counts. */
export type ProfileFreshnessResult = ApiSchemas["CareerProfileFreshness"];

/** What a derivation would send and roughly cost, before the person starts it (#3183). */
export type ProfileDerivationEstimateResult = ApiSchemas["CareerProfileDerivationEstimate"];

/** The facts and issues that replace the latest version's, as the API takes them. */
export type CanonicalCandidateProfileEditPatchInput =
  ApiInput<"PATCH /v1/workspaces/{workspaceId}/profiles/{profileId}">["body"]["patch"];

export interface CanonicalCandidateProfileEditInput {
  readonly workspaceId: string;
  readonly profileId: string;
  /** The latest version the editor read; stale writes are rejected by the app. */
  readonly expectedVersion: number;
  readonly patch: CanonicalCandidateProfileEditPatchInput;
}

export type CanonicalCandidateProfileFactResult = CareerProfileView["facts"][number];
export type CanonicalCandidateProfileIssueResult = CareerProfileView["issues"][number];
export type CanonicalCandidateProfileProvenanceReferenceResult =
  CanonicalCandidateProfileIssueResult["sourceRefs"][number];

/** A saved career profile version as the screens hold it: the API's profile, named by its ids. */
export interface CanonicalCandidateProfileRecordResult
  extends Pick<
      CareerProfileView,
      "version" | "parentVersion" | "status" | "createdAt" | "updatedAt" | "facts" | "issues"
    >,
    Pick<ApiSchemas["CareerProfile"], "workspaceId" | "checksum"> {
  readonly profileId: string;
  readonly reviewedAt: string | null;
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
