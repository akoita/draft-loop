import type { LedgerCapabilities } from "./accomplishment-ledger-capabilities.js";
import type { ActivityFeedCapabilities } from "./activity-feed-capabilities.js";
import type { ApplicationSummaryView } from "./application-contract.js";
import type { ApplicationFolderCapabilities } from "./application-folder-capabilities.js";
import type {
  ApplicationJobResult,
  CanonicalCandidateProfileCancelResult,
  CanonicalCandidateProfileDeriveInput,
  CanonicalCandidateProfileEditInput,
  CanonicalCandidateProfileListResult,
  CanonicalCandidateProfileProgressResult,
  CanonicalCandidateProfileRecordResult,
  KnowledgeCurrentResult,
  KnowledgeFileImportResult,
  KnowledgeReadinessResult,
  KnowledgeSelectionEntry,
  KnowledgeSelectionResult,
  ModelCandidate,
  ModelDiscoveryProvider,
  ModelProfileSupportResult,
  ModelsListResult,
  ModelsPreviewIndependenceResult,
  OpportunityCreateInput,
  OpportunityEditInput,
  OpportunityLatestResult,
  OpportunityListResult,
  OpportunityRecordResult,
  ProfileDerivationEstimateInput,
  ProfileDerivationEstimateResult,
  ProfileFreshnessResult,
  ReviewedCanonicalCandidateProfileCatalogResult,
  SavedCanonicalCandidateProfileSummary,
  WorkspaceConfigureModelsInput,
  WritingPolicyReadResult,
} from "./bridge.js";
import type { KnowledgeEnsureDefaultResult } from "./career-evidence-contract.js";
import type { CoverLetterKitCapabilities } from "./cover-letter-kit-capabilities.js";
import type { FactSuggestionCapabilities } from "./fact-suggestions-capabilities.js";
import type { FactUsageCapabilities } from "./fact-usage-capabilities.js";
import type { FindingsReportCapabilities } from "./findings-report-capabilities.js";
import type { ReviewScreenPort, ReviewScreenState } from "./model.js";
import type { NewApplicationJob } from "./new-application-model.js";
import type { RunRequirementEvidenceCapabilities } from "./run-requirement-evidence-capabilities.js";
import type { RunTraceCapabilities } from "./run-trace-capabilities.js";

export type {
  ActivityFeedCapabilities,
  ApplicationFolderCapabilities,
  CoverLetterKitCapabilities,
  FactSuggestionCapabilities,
  FactUsageCapabilities,
  FindingsReportCapabilities,
  LedgerCapabilities,
  RunRequirementEvidenceCapabilities,
  RunTraceCapabilities,
};

import type { TransmissionGrantResult } from "./transmission-grant-contract.js";

/**
 * The setup form's own view of a port: choosing models, and asking about them.
 *
 * `listModels` and `previewIndependence` are present only when the host
 * actually offers the capability, so an absent one is a fact the form can
 * report rather than a call that fails later.
 */
export interface WorkspaceSetupCapabilities {
  readonly configureModels?: (
    workspaceId: string,
    selection: Omit<WorkspaceConfigureModelsInput, "workspaceId">,
  ) => Promise<ReviewScreenState>;
  /**
   * Reads the policy text to edit; a workspace without a policy gets the starting template.
   * A checksum reads that exact version from the workspace's history instead.
   */
  readonly readWritingPolicy?: (
    workspaceId: string,
    checksum?: string,
  ) => Promise<WritingPolicyReadResult>;
  /** Saves policy text as a new activated version and returns the refreshed review state. */
  readonly saveWritingPolicy?: (workspaceId: string, content: string) => Promise<ReviewScreenState>;
  readonly listModels?: (provider: ModelDiscoveryProvider) => Promise<ModelsListResult>;
  readonly previewIndependence?: (
    author: ModelCandidate,
    critic: ModelCandidate,
  ) => Promise<ModelsPreviewIndependenceResult>;
  readonly getModelProfileSupport?: (workspaceId: string) => Promise<ModelProfileSupportResult>;
}

export interface HostOpportunityCapabilities {
  readonly createOpportunity?: (
    input: Omit<OpportunityCreateInput, "workspaceId">,
  ) => Promise<OpportunityRecordResult>;
  readonly getOpportunity?: (briefId: string, version?: number) => Promise<OpportunityRecordResult>;
  readonly listOpportunityVersions?: (briefId: string) => Promise<OpportunityListResult>;
  /** The workspace's most recent opportunity brief (draft or reviewed), or `null` when none. */
  readonly getLatestOpportunity?: () => Promise<OpportunityLatestResult>;
  /** The job description of the loaded application, read back for the review screen. */
  readonly getApplicationJob?: () => Promise<ApplicationJobResult>;
  /** Saves a copy of the loaded application's job page: read once more, or the pasted text. */
  readonly saveApplicationJobCopy?: (text?: string) => Promise<ApplicationJobResult>;
  /** Replaces the loaded application's job: new text, an approved job page or a file. */
  readonly replaceApplicationJob?: (job: NewApplicationJob) => Promise<ApplicationJobResult>;
  readonly editOpportunity?: (
    input: Omit<OpportunityEditInput, "workspaceId">,
  ) => Promise<OpportunityRecordResult>;
  readonly reviewOpportunity?: (
    briefId: string,
    expectedVersion: number,
  ) => Promise<OpportunityRecordResult>;
}

export interface HostProfileCapabilities {
  readonly deriveCanonicalCandidateProfile?: (
    input: Omit<CanonicalCandidateProfileDeriveInput, "workspaceId">,
  ) => Promise<CanonicalCandidateProfileRecordResult>;
  /** Reports a pending generation's bounded call progress; answerable while it runs. */
  readonly getCanonicalCandidateProfileProgress?: (
    profileId: string,
  ) => Promise<CanonicalCandidateProfileProgressResult>;
  /** The companies the person already agreed to send documents to (#3599); absent without it. */
  readonly getTransmissionGrant?: () => Promise<TransmissionGrantResult>;
  /** Stops a pending generation before any further provider call; nothing is saved. */
  readonly cancelCanonicalCandidateProfileGeneration?: (
    profileId: string,
  ) => Promise<CanonicalCandidateProfileCancelResult>;
  readonly getCanonicalCandidateProfile?: (
    profileId: string,
    version?: number,
  ) => Promise<CanonicalCandidateProfileRecordResult>;
  readonly listCanonicalCandidateProfileVersions?: (
    profileId: string,
  ) => Promise<CanonicalCandidateProfileListResult>;
  readonly editCanonicalCandidateProfile?: (
    input: Omit<CanonicalCandidateProfileEditInput, "workspaceId">,
  ) => Promise<CanonicalCandidateProfileRecordResult>;
  readonly reviewCanonicalCandidateProfile?: (
    profileId: string,
    expectedVersion: number,
  ) => Promise<CanonicalCandidateProfileRecordResult>;
  readonly listReviewedCanonicalCandidateProfiles?: (
    workspaceId: string,
  ) => Promise<ReviewedCanonicalCandidateProfileCatalogResult>;
  /** Every saved profile (draft or reviewed), newest first. */
  readonly listCanonicalCandidateProfileSummaries?: (
    workspaceId: string,
  ) => Promise<readonly SavedCanonicalCandidateProfileSummary[]>;
  /** Whether a saved profile is current with the career evidence, as counts only. */
  readonly getCandidateProfileFreshness?: (
    workspaceId: string,
    profileId: string,
  ) => Promise<ProfileFreshnessResult>;
  /** What an update would send and roughly cost, before it starts (#3183). */
  readonly estimateCanonicalCandidateProfileDerivation?: (
    input: Omit<ProfileDerivationEstimateInput, "workspaceId">,
  ) => Promise<ProfileDerivationEstimateResult>;
  /** Where each fact may be used (#2259); absent on a host without usage levels. */
  readonly factUsage?: FactUsageCapabilities;
  /** Suggested profile updates (#3069); absent on a host without them. */
  readonly factSuggestions?: FactSuggestionCapabilities;
  /** The accomplishment ledger (#3526); absent on a host without one. */
  readonly ledger?: LedgerCapabilities;
}

export interface HostKnowledgeCapabilities {
  readonly getCurrentCandidateKnowledge?: (workspaceId: string) => Promise<KnowledgeCurrentResult>;
  readonly selectCandidateKnowledgeBase?: (
    workspaceId: string,
    entry: KnowledgeSelectionEntry,
  ) => Promise<KnowledgeSelectionResult>;
  readonly importCandidateKnowledgeFile?: (
    storeId: string,
    knowledgeBaseId: string,
  ) => Promise<KnowledgeFileImportResult>;
  /** Saves typed or pasted text as one plain-text source; the call is the person's approval. */
  readonly importCandidateKnowledgeText?: (
    storeId: string,
    knowledgeBaseId: string,
    pasted: { readonly title: string; readonly text: string },
  ) => Promise<KnowledgeFileImportResult>;
  readonly getCandidateKnowledgeReadiness?: (
    storeId: string,
    knowledgeBaseId: string,
  ) => Promise<KnowledgeReadinessResult>;
  /**
   * Creates the default store and base in Redakloop application data when absent; no dialog. A
   * host without store folders also takes a name the person typed, and makes or reuses that base.
   */
  readonly ensureDefaultCandidateKnowledgeBase?: (
    workspaceId: string,
    displayName?: string,
  ) => Promise<KnowledgeEnsureDefaultResult>;
}

export type HostSetupPort = ReviewScreenPort &
  WorkspaceSetupCapabilities &
  HostOpportunityCapabilities &
  HostProfileCapabilities &
  HostKnowledgeCapabilities &
  HostApplicationCapabilities;

/** Job applications inside the open workspace (ADR 0010), present when the host offers them. */
export interface HostApplicationCapabilities {
  readonly listApplications?: (workspaceId: string) => Promise<readonly ApplicationSummaryView[]>;
  /**
   * Creates an application and resolves with its summary. The job is pasted text, `{ url }`: a
   * job page the person approved fetching, read only when requirements are extracted, or
   * `{ file }`: an attached file whose text the host keeps as if pasted.
   */
  readonly createApplication?: (
    workspaceId: string,
    name: string,
    job: NewApplicationJob,
  ) => Promise<ApplicationSummaryView>;
  /** Archives (`true`) or restores (`false`) an application and resolves with its summary. */
  readonly archiveApplication?: (
    workspaceId: string,
    applicationId: string,
    archived: boolean,
  ) => Promise<ApplicationSummaryView>;
  /** Renames an application, the default one included, and resolves with its summary. */
  readonly renameApplication?: (
    workspaceId: string,
    applicationId: string,
    name: string,
  ) => Promise<ApplicationSummaryView>;
  /** Folders that group applications on Home; absent on a host without them. */
  readonly applicationFolders?: ApplicationFolderCapabilities;
  /** Reads a run's trace for Run details; absent on a host that records none. */
  readonly runTrace?: RunTraceCapabilities;
  /** Saves a run's findings report as a file (#3423); absent on a host without it. */
  readonly findingsReport?: FindingsReportCapabilities;
  /** The workspace activity feed (#3560); absent on a host that keeps none. */
  readonly activityFeed?: ActivityFeedCapabilities;
  /** Reads which evidence supports each requirement of a run; absent on a host without it. */
  readonly runRequirementEvidence?: RunRequirementEvidenceCapabilities;
  /** The cover letter writing kit and the person's own letter (#3279); absent without them. */
  readonly coverLetterKit?: CoverLetterKitCapabilities;
  /** Sets the model pair one application's new runs use, or clears it with `null`. */
  readonly setApplicationModels?: (
    workspaceId: string,
    applicationId: string,
    modelProfiles: ApplicationSummaryView["modelProfiles"],
  ) => Promise<ApplicationSummaryView>;
  /** Sets the language a created application's new runs write in, or clears it with `null`. */
  readonly setApplicationLanguage?: (
    workspaceId: string,
    applicationId: string,
    language: string | null,
  ) => Promise<ApplicationSummaryView>;
  /**
   * Scopes later loads and run starts to one application, or back to the workspace-wide view with
   * `null`. Opening another workspace clears the scope. `openRunId` opens that run of the
   * application instead of its latest, such as the run whose draft the person chose.
   */
  readonly selectApplication?: (applicationId: string | null, openRunId?: string) => void;
  /**
   * Opens one of the scoped application's runs, read-only when it is not the latest, and resolves
   * with its review; `null` returns to the latest run. Scoping another application, opening a
   * workspace or starting a review returns to the latest run too.
   */
  readonly openRun?: (runId: string | null) => Promise<ReviewScreenState>;
  /**
   * Reads one of the scoped application's runs for the run comparison. Unlike `openRun` it
   * leaves the review on the run it shows: later loads and changes still target that run.
   */
  readonly loadRunForComparison?: (runId: string) => Promise<ReviewScreenState>;
  /**
   * Uses one of the scoped application's runs for approval and export, with the person's
   * optional reason, then opens it; resolves with its review. Nothing about any run changes.
   */
  readonly chooseRun?: (
    workspaceId: string,
    runId: string,
    reason: string | null,
  ) => Promise<ReviewScreenState>;
}

export class HostBridgeError extends Error {
  public readonly code: string;

  public constructor(code: string, message: string) {
    super(message);
    this.name = "HostBridgeError";
    this.code = code;
  }
}
