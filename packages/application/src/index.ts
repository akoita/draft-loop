import type {
  EvidenceRetrievalInspection,
  IndependentReviewRecord,
  ScoredEvidenceChunk,
  WritingPolicy,
  WritingPolicyLineage,
} from "@draft-loop/domain";
import type { DraftContinuationOffer, RunSnapshot, RunTracer } from "@draft-loop/orchestrator";
import type { OutputFormat, PdfPrinter } from "@draft-loop/rendering";
import type {
  AdjudicatedRevisionEffectOverride,
  ArtifactEvidenceReference,
  AuthorAdjudicationDecisionInput,
  IndependentReadinessReport,
} from "@draft-loop/schemas";
import type { RunRecord } from "@draft-loop/schemas/run-record";
import type { RunRequirementEvidence } from "@draft-loop/schemas/run-requirement-evidence";
import type {
  CanonicalCandidateProfileVersionRecord,
  OpportunityBriefVersionRecord,
} from "@draft-loop/storage";
import type { SaveAcceptedProfileChangesCommand } from "./accepted-profile-changes.js";
import type {
  AccomplishmentLedgerBuildResult,
  BuildAccomplishmentLedgerCommand,
} from "./accomplishment-ledger-build.js";
import type {
  ApplicationBriefExtractionResult,
  ExtractApplicationBriefCommand,
} from "./application-brief-extraction.js";
import type {
  ImportApplicationBundleCommand,
  ImportApplicationBundleResult,
} from "./application-bundle-import.js";
import type {
  ApplicationFolderView,
  CreateApplicationFolderCommand,
  DeleteApplicationFolderCommand,
  DeleteApplicationFolderResult,
  ListApplicationFoldersCommand,
  MoveApplicationCommand,
  RenameApplicationFolderCommand,
} from "./application-folders.js";
import type {
  RecordApplicationJobPageCommand,
  ReplaceApplicationJobCommand,
} from "./application-job-page.js";
import type { CanonicalCandidateProfileDerivationResult } from "./candidate-profile-derivation.js";
import type { CanonicalCandidateProfileDerivationEstimate } from "./candidate-profile-derivation-estimate.js";
import type {
  CandidateProfileFreshness,
  CandidateProfileFreshnessCommand,
} from "./candidate-profile-freshness.js";
import type { CanonicalCandidateProfilePatch } from "./candidate-profile-persistence.js";
import type { CanonicalProfileExtractionProgressListener } from "./canonical-profile-extraction-progress.js";
import type { ChooseApplicationRunCommand } from "./chosen-run.js";
import { CliUserError } from "./cli-user-error.js";
import type { RunCriticFallback } from "./critic-fallback.js";
import type { EvidenceModePreview, EvidenceModePreviewCommand } from "./evidence-mode-preview.js";
import type { ExportPreview, ExportPreviewCommand } from "./export-preview.js";
import type { CompactHistoryCommand, CompactHistoryResult } from "./history-compaction.js";
import type { EstimateLocalCanonicalProfileDerivationCommand } from "./local-profile-derivation.js";
import type { ChoosableModelProfileEffort } from "./model-profile-efforts.js";
import type {
  OpportunityDraftPatch,
  OpportunityIntakeDependencies,
  OpportunitySourceInput,
} from "./opportunity-intake.js";
import type { RunApplicationPlan } from "./run-application-plan.js";
import type { RunAuthorInput } from "./run-author-input.js";
import type { RunRequirementText } from "./run-context-read.js";
import type { RunCvSelectionDetails } from "./run-cv-selection-read.js";
import type { RunEvidenceMode } from "./run-evidence-mode.js";
import type { RunEvidenceUsage } from "./run-evidence-usage.js";
import type {
  RunExport,
  RunExportContent,
  RunExportContentCommand,
  RunExportsCommand,
} from "./run-exports.js";
import type { RunInputs } from "./run-inputs-read.js";
import type { RunListRow, RunListRowsCommand } from "./run-list-rows-read.js";
import type { RunModels } from "./run-models-read.js";
import type { ReleasePauseCommand } from "./run-pause-release.js";
import type { RunRecordCommand } from "./run-record-read.js";
import type { RunReview, RunReviewCommand } from "./run-review.js";
import type { ImportApplicationCommand } from "./workspace-application-import.js";
import type {
  ApplicationView,
  ArchiveApplicationCommand,
  CreateApplicationCommand,
  DeleteApplicationCommand,
  GetApplicationCommand,
  ImportedApplicationView,
  ListApplicationsCommand,
  RenameApplicationCommand,
  SetApplicationLanguageCommand,
  SetApplicationModelsCommand,
} from "./workspace-applications.js";

export type {
  EvidenceRetrievalInspection,
  IndependentReviewRecord,
  ScoredEvidenceChunk,
  WritingPolicy,
  WritingPolicyLineage,
};

export interface ApplicationIo {
  readonly write: (line: string) => void;
}

export interface InitializeWorkspaceCommand {
  readonly root: string;
  readonly jobDescription: string;
  readonly sources: string;
  readonly language?: string;
  readonly instructions?: string;
  readonly truthfulnessPolicy?: string;
  readonly authorCompany?: string;
  readonly authorModel?: string;
  readonly criticCompany?: string;
  readonly criticModel?: string;
  /** The weights the author descends from; derived from company and model id when absent. */
  readonly authorLineage?: string;
  /** The weights the critic descends from; derived from company and model id when absent. */
  readonly criticLineage?: string;
  /** Why one lineage on both sides is acceptable; recorded with every run. */
  readonly independenceOverrideRationale?: string;
  /** Loopback base URL of the local inference server, when a company is `local`. */
  readonly localEndpoint?: string;
  readonly maxRounds?: number;
  readonly maxCostUsd?: number;
  readonly maxDurationMs?: number;
  readonly maxWords?: number;
  readonly maxCharacters?: number;
  readonly requiredSections?: readonly string[];
  readonly fixtureMode?: boolean;
  /** Revise unattended up to the round limit; see `ConfigureAutopilotCommand`. */
  readonly autopilot?: boolean;
}

/**
 * The models an existing workspace should use from its next run onward.
 *
 * Unlike `InitializeWorkspaceCommand` the pairing fields are required, because
 * the configuration is replaced whole rather than merged: an omitted lineage or
 * rationale means "this pairing has none", never "keep whatever the last
 * pairing had". A rationale justifies one specific pairing, so carrying one
 * across a change of models would record a justification nobody gave.
 */
export interface ReconfigureWorkspaceModelsCommand {
  readonly root: string;
  readonly authorCompany: string;
  readonly authorModel: string;
  readonly criticCompany: string;
  readonly criticModel: string;
  /** The weights the author descends from; derived from company and model id when absent. */
  readonly authorLineage?: string;
  /** The weights the critic descends from; derived from company and model id when absent. */
  readonly criticLineage?: string;
  /** Why one lineage on both sides is acceptable for this new pairing. */
  readonly independenceOverrideRationale?: string;
  /** Loopback base URL of the local inference server, when a company is `local`. */
  readonly localEndpoint?: string;
}

/**
 * Turn autopilot on or off for a workspace.
 *
 * With autopilot on, a run keeps revising through blocking findings until the
 * round limit and pauses only when the draft is ready or a conflict (a disputed
 * claim or blocking factuality finding) is still there after one revision.
 */
export interface ConfigureAutopilotCommand {
  readonly root: string;
  readonly enabled: boolean;
}

/** The run budget a workspace gives its next runs; a limit left out falls back to the ceiling. */
export interface ConfigureRunBudgetCommand {
  readonly root: string;
  readonly maxRounds: number;
  readonly maxCostUsd?: number;
  readonly maxDurationMs?: number;
}

export interface ConfigureWritingPolicyCommand {
  readonly root: string;
  /** Local Markdown or text file deliberately selected by the candidate. */
  readonly sourcePath?: string;
  /** The policy's Markdown text, as the hosted service receives it; never with `sourcePath`. */
  readonly content?: string;
  /** Import without changing the managed file or active workspace policy. */
  readonly activate?: boolean;
}

/** Safe identity and lineage metadata for one immutable writing-policy version. */
export interface WritingPolicyVersionMetadata {
  readonly checksum: string;
  readonly version: string;
  readonly schemaVersion: number;
  readonly createdAt: string;
  readonly priorChecksum: string | null;
}

/** A policy version with content only when an exact local read requested it. */
export interface WritingPolicyVersionView extends WritingPolicyVersionMetadata {
  readonly policy?: WritingPolicy;
}

export interface GetWritingPolicyCommand {
  readonly root: string;
  /** Omit to read the current leaf; supply an exact lowercase SHA-256 checksum otherwise. */
  readonly checksum?: string;
  /** Exact local reads may request policy content; metadata reads never include it. */
  readonly includeContent?: boolean;
}

export interface ListWritingPolicyVersionsCommand {
  readonly root: string;
  /** History is metadata-only unless an explicit local content read is requested. */
  readonly includeContent?: boolean;
}

export interface ReadRunWritingPolicyCommand {
  readonly root: string;
  readonly runId?: string;
}

export interface RunWritingPolicyProjection {
  readonly effective: WritingPolicyVersionMetadata;
  readonly lineage: WritingPolicyLineage;
  readonly base?: WritingPolicyVersionMetadata;
  readonly override?: WritingPolicyVersionMetadata;
}

export interface ConfigureKnowledgeSelectionEntry {
  /** Local candidate-knowledge store root; retained only in local workspace configuration. */
  readonly storeRoot: string;
  /** Pinned opaque store identity, checked again whenever a run is created. */
  readonly storeId: string;
  /** Pinned candidate knowledge base identity within the store. */
  readonly knowledgeBaseId: string;
}

export interface ConfigureKnowledgeSelectionCommand {
  readonly root: string;
  readonly entries: readonly ConfigureKnowledgeSelectionEntry[];
  /** Required when selecting more than one logical store/base pair. */
  readonly combinationApproved?: boolean;
}

export interface WorkspaceDescriptor {
  readonly id: string;
  readonly root: string;
  readonly jobDescriptionPath: string;
  readonly sourceDirectory: string;
  /** Workspace-relative policy path. Policy text is never candidate evidence. */
  readonly writingPolicyPath?: string;
  /** Active policy identity; policy content is intentionally not exposed here. */
  readonly activeWritingPolicy?: WritingPolicyVersionMetadata;
  /** Flat aliases for adapters that only need the active identity fields. */
  readonly writingPolicyChecksum?: string;
  readonly writingPolicyVersion?: string;
  readonly language: string;
  readonly outputFormat: "markdown";
  readonly requiredSections: readonly string[];
  readonly maxRounds: number;
  readonly maxCostUsd?: number;
  readonly maxDurationMs?: number;
  readonly maxWords?: number;
  readonly maxCharacters?: number;
  readonly author: { readonly company: string; readonly model: string };
  readonly critic: { readonly company: string; readonly model: string };
  /** Where a `local` company sends material; absent when no local endpoint is configured. */
  readonly localEndpoint?: string;
  readonly fixtureMode: boolean;
  /** Whether runs revise unattended up to the round limit; absent means off. */
  readonly autopilot?: boolean;
  readonly latestRunId?: string;
  /** Safe summary of the configured candidate-knowledge selection; roots stay local-only. */
  readonly candidateKnowledgeSelection?: readonly {
    readonly storeId: string;
    readonly knowledgeBaseId: string;
  }[];
}

export interface StartRunCommand {
  readonly root: string;
  /**
   * The id the new run gets, for a caller that must know it before the run is saved, such as the
   * hosted API reserving credits for it. Omitted means the service picks one; the caller
   * keeps it unique, as a freshly generated id is.
   */
  readonly runId?: string;
  readonly allowProviderData?: boolean;
  /** Exact author and critic profile versions to bind to this run only. */
  readonly modelProfiles?: ModelProfileReferences;
  /** Exact immutable reviewed opportunity version to bind to the new run. */
  readonly opportunityBrief?: OpportunityBriefSelection;
  /** Exact immutable reviewed candidate-profile version to bind to the new run. */
  readonly candidateProfile?: CandidateProfileSelection;
  /** Exact immutable policy history version for a reviewed opportunity override. */
  readonly writingPolicyOverrideChecksum?: string;
  /** The application the run belongs to; omitted means the workspace's default application. */
  readonly applicationId?: string;
}

export interface ModelProfileReference {
  readonly id: string;
  readonly version: number;
  /** A reasoning level the profile allows; absent means the profile's own level. */
  readonly effort?: ChoosableModelProfileEffort | undefined;
}

export interface ModelProfileReferences {
  readonly author: ModelProfileReference;
  readonly critic: ModelProfileReference;
}

export type BeginRunCommand = StartRunCommand;

/** Exact, provider-independent adjudication supplied by a review surface. */
export interface RequestAdjudicatedRevisionCommand {
  readonly root: string;
  readonly runId?: string;
  readonly report: IndependentReadinessReport;
  readonly decisions: readonly AuthorAdjudicationDecisionInput[];
  readonly acceptedEffectOverrides?: readonly AdjudicatedRevisionEffectOverride[];
}

export interface OpportunityBriefSelection {
  readonly briefId: string;
  readonly version: number;
}

export interface CandidateProfileSelection {
  readonly profileId: string;
  readonly version: number;
}

export interface ResumeRunCommand {
  readonly root: string;
  readonly runId?: string;
  readonly allowProviderData?: boolean;
  readonly signal?: AbortSignal;
  /** Receives the run's content-free spans (#2686); absent records none. */
  readonly tracer?: RunTracer;
  /** The deployment's fallback critic for provider errors the run cannot wait out (#3131). */
  readonly criticFallback?: RunCriticFallback;
  /** Lets the run go on once past its limit to reach a first draft (#4139); absent never does. */
  readonly draftContinuation?: DraftContinuationOffer;
}

export type LifecycleAction =
  | "pause"
  | "stop"
  | "approve"
  | "revision"
  | "recover-review"
  | "recover-round-budget"
  | "return-to-checked"
  | "set-aside"
  | "take-back";

export interface LifecycleCommand {
  readonly root: string;
  readonly action: LifecycleAction;
  readonly runId?: string;
  /** Approval only: the person's reason for approving past failing final CV checks. */
  readonly readinessOverrideRationale?: string;
  /** Revision only: one round past the run's limits, under the reservation that pays for it. */
  readonly extraRound?: { readonly reservationId: string };
  /** Revision only: the candidate's short direction for the author of the next round. */
  readonly candidateDirection?: string;
}

export interface StatusCommand {
  readonly root: string;
  readonly runId?: string;
}

export interface CreateOpportunityCommand {
  readonly root: string;
  readonly id?: string;
  readonly sources: readonly OpportunitySourceInput[];
  readonly allowProviderData?: boolean;
  readonly createdAt?: string;
  /** Aborting before the brief is saved stops the provider request and persists nothing. */
  readonly signal?: AbortSignal;
  /** The application the brief belongs to; omitted means the workspace's default application. */
  readonly applicationId?: string;
  /**
   * Fetches an approved URL source in place of the default, such as one that keeps the page's
   * text for the caller so the page is fetched only once (#1812).
   */
  readonly ingestUrl?: NonNullable<OpportunityIntakeDependencies["ingestUrl"]>;
}

export interface GetOpportunityCommand {
  readonly root: string;
  readonly briefId: string;
  /** Omit to load the latest persisted version. */
  readonly version?: number;
}

export interface ListOpportunityVersionsCommand {
  readonly root: string;
  readonly briefId: string;
}

export interface EditOpportunityCommand {
  readonly root: string;
  readonly briefId: string;
  readonly expectedVersion: number;
  readonly patch: OpportunityDraftPatch;
  readonly createdAt?: string;
}

export interface ReviewOpportunityCommand {
  readonly root: string;
  readonly briefId: string;
  readonly expectedVersion: number;
  readonly reviewedAt?: string;
}

export interface DeriveCanonicalCandidateProfileCommand {
  readonly root: string;
  readonly profileId: string;
  readonly allowProviderData: boolean;
  readonly createdAt?: string;
  /** Stops extraction before the next provider call; no profile version is saved. */
  readonly signal?: AbortSignal;
  /** Receives content-free progress for bounded multi-call extractions. */
  readonly onProgress?: CanonicalProfileExtractionProgressListener;
  /** Extract every source again instead of only new or changed ones. */
  readonly fullExtraction?: boolean;
}

export interface GetCanonicalCandidateProfileCommand {
  readonly root: string;
  readonly profileId: string;
  /** Omit to load the latest persisted version. */
  readonly version?: number;
}

export interface ListCanonicalCandidateProfileVersionsCommand {
  readonly root: string;
  readonly profileId?: string;
}

export interface EditCanonicalCandidateProfileCommand {
  readonly root: string;
  readonly profileId: string;
  readonly expectedVersion: number;
  readonly patch: CanonicalCandidateProfilePatch;
  readonly updatedAt?: string;
}

export interface ReviewCanonicalCandidateProfileCommand {
  readonly root: string;
  readonly profileId: string;
  readonly expectedVersion: number;
  readonly reviewedAt?: string;
}

export interface ExportCommand {
  readonly root: string;
  readonly runId?: string;
  readonly outputPath?: string;
  readonly format?: OutputFormat;
  /** A built-in rendering template id, such as `classic` or `compact`; Classic when omitted. */
  readonly templateId?: string;
  /** Prints a PDF through a browser engine; the desktop host passes one, the CLI does not. */
  readonly printPdf?: PdfPrinter;
}

export interface LatestExportPathCommand {
  readonly root: string;
  readonly runId: string;
  /** Omit to find the latest completed export of any format. */
  readonly format?: OutputFormat;
}

export interface QueryEvidenceCommand {
  readonly root: string;
  readonly query: string;
  readonly limit?: number;
}

export type FindingDecision = "pending" | "accepted" | "rejected" | "deferred" | "overridden";

export type RecordReviewDecisionCommand =
  | {
      readonly root: string;
      readonly runId: string;
      readonly kind: "finding";
      readonly targetId: string;
      readonly decision: FindingDecision;
      readonly rationale?: string;
      /** Who decided, as the decision log records it; the person's own review by default. */
      readonly actor?: `agent:${string}`;
    }
  | {
      readonly root: string;
      readonly runId: string;
      readonly kind: "edit";
      readonly targetId: string;
      readonly replacementText: string;
      readonly actor?: `agent:${string}`;
    }
  | {
      readonly root: string;
      readonly runId: string;
      /** A line the candidate adds to the draft under review; `targetId` names the addition. */
      readonly kind: "addition";
      readonly targetId: string;
      /** The block of the draft the line follows. */
      readonly afterBlockId: string;
      /** The line; empty takes a recorded addition back. */
      readonly text: string;
      /** What the line rests on, resolved by the caller from the candidate's own material. */
      readonly evidence: readonly ArtifactEvidenceReference[];
      /** The accomplishment the line is built from, kept so a rewording names it again. */
      readonly source?: { readonly profileId: string; readonly entryId: string };
      readonly actor?: `agent:${string}`;
    };

export interface ApplicationDriver {
  readonly initialize: (
    command: InitializeWorkspaceCommand,
    io?: ApplicationIo,
  ) => Promise<WorkspaceDescriptor>;
  readonly readWorkspace: (root: string) => Promise<WorkspaceDescriptor>;
  /**
   * Replace the models an existing workspace will use from its next run.
   *
   * Runs already recorded keep the pairing they ran with; only run creation
   * reads this, and it reads the configuration afresh. Refused while a run is
   * executing, because changing the pairing under a run in flight would make
   * the run's own record of what it used untrue.
   */
  readonly reconfigureModels: (
    command: ReconfigureWorkspaceModelsCommand,
    io?: ApplicationIo,
  ) => Promise<WorkspaceDescriptor>;
  /** Turn autopilot on or off; applies from the next run action. */
  readonly configureAutopilot?: (
    command: ConfigureAutopilotCommand,
    io?: ApplicationIo,
  ) => Promise<WorkspaceDescriptor>;
  /** Replace the run budget; applies from the next run. Recorded runs keep theirs (#1993). */
  readonly configureRunBudget?: (
    command: ConfigureRunBudgetCommand,
    io?: ApplicationIo,
  ) => Promise<WorkspaceDescriptor>;
  /** Import and activate an explicitly selected local writing-policy file. */
  readonly configureWritingPolicy: (
    command: ConfigureWritingPolicyCommand,
    io?: ApplicationIo,
  ) => Promise<WorkspaceDescriptor>;
  readonly getWritingPolicy?: (
    command: GetWritingPolicyCommand,
  ) => Promise<WritingPolicyVersionView | undefined>;
  readonly listWritingPolicyVersions?: (
    command: ListWritingPolicyVersionsCommand,
  ) => Promise<readonly WritingPolicyVersionView[]>;
  /** Validate and persist an explicit local candidate-knowledge selection. */
  readonly configureKnowledgeSelection: (
    command: ConfigureKnowledgeSelectionCommand,
    io?: ApplicationIo,
  ) => Promise<WorkspaceDescriptor>;
  /** Persist the run and its context without starting provider execution. */
  readonly begin: (command: BeginRunCommand, io?: ApplicationIo) => Promise<RunSnapshot>;
  readonly start: (command: StartRunCommand, io?: ApplicationIo) => Promise<RunSnapshot>;
  readonly resume: (command: ResumeRunCommand, io?: ApplicationIo) => Promise<RunSnapshot>;
  /** Stage an exact adjudication without opening a provider adapter. */
  readonly requestAdjudicatedRevision?: (
    command: RequestAdjudicatedRevisionCommand,
    io?: ApplicationIo,
  ) => Promise<RunSnapshot>;
  readonly lifecycle: (command: LifecycleCommand, io?: ApplicationIo) => Promise<RunSnapshot>;
  readonly status: (command: StatusCommand, io?: ApplicationIo) => Promise<RunSnapshot | undefined>;
  readonly createOpportunity: (
    command: CreateOpportunityCommand,
  ) => Promise<OpportunityBriefVersionRecord>;
  readonly getOpportunity: (
    command: GetOpportunityCommand,
  ) => Promise<OpportunityBriefVersionRecord | undefined>;
  readonly listOpportunityVersions: (
    command: ListOpportunityVersionsCommand,
  ) => Promise<readonly OpportunityBriefVersionRecord[]>;
  readonly editOpportunity: (
    command: EditOpportunityCommand,
  ) => Promise<OpportunityBriefVersionRecord>;
  readonly reviewOpportunity: (
    command: ReviewOpportunityCommand,
  ) => Promise<OpportunityBriefVersionRecord>;
  readonly deriveCanonicalCandidateProfile: (
    command: DeriveCanonicalCandidateProfileCommand,
  ) => Promise<CanonicalCandidateProfileDerivationResult>;
  readonly getCanonicalCandidateProfile: (
    command: GetCanonicalCandidateProfileCommand,
  ) => Promise<CanonicalCandidateProfileVersionRecord | undefined>;
  readonly listCanonicalCandidateProfileVersions: (
    command: ListCanonicalCandidateProfileVersionsCommand,
  ) => Promise<readonly CanonicalCandidateProfileVersionRecord[]>;
  /** Builds and keeps the ledger of the profile's newest reviewed version (#3518). */
  readonly buildAccomplishmentLedger?: (
    command: BuildAccomplishmentLedgerCommand,
  ) => Promise<AccomplishmentLedgerBuildResult>;
  /** What deriving the profile would send now, without a model call (#3182). */
  readonly estimateCanonicalCandidateProfileDerivation?: (
    command: EstimateLocalCanonicalProfileDerivationCommand,
  ) => Promise<CanonicalCandidateProfileDerivationEstimate>;
  /** Whether the profile is current with the career evidence; offered by the local driver. */
  readonly getCandidateProfileFreshness?: (
    command: CandidateProfileFreshnessCommand,
  ) => Promise<CandidateProfileFreshness>;
  readonly editCanonicalCandidateProfile: (
    command: EditCanonicalCandidateProfileCommand,
  ) => Promise<CanonicalCandidateProfileVersionRecord>;
  readonly reviewCanonicalCandidateProfile: (
    command: ReviewCanonicalCandidateProfileCommand,
  ) => Promise<CanonicalCandidateProfileVersionRecord>;
  readonly export: (command: ExportCommand, io?: ApplicationIo) => Promise<string>;
  readonly latestExportPath: (command: LatestExportPathCommand) => Promise<string | null>;
  readonly queryEvidence: (
    command: QueryEvidenceCommand,
    io?: ApplicationIo,
  ) => Promise<readonly ScoredEvidenceChunk[]>;
  readonly inspectEvidenceRetrieval: (
    command: QueryEvidenceCommand,
    io?: ApplicationIo,
  ) => Promise<EvidenceRetrievalInspection>;
  readonly recordReviewDecision: (command: RecordReviewDecisionCommand) => Promise<void>;
  /**
   * What independence a run recorded when it was configured.
   *
   * Separate from `status` because it is read from the run's context snapshot
   * rather than from the run itself, and because a reader must be able to ask
   * without driving the run. Resolves to `undefined` when the workspace has no
   * run, the run is unknown, or the run predates independence being recorded:
   * an approval surface has to be able to say "not recorded" rather than fail.
   */
  readonly readIndependentReview: (
    command: StatusCommand,
  ) => Promise<IndependentReviewRecord | undefined>;
  readonly readRunWritingPolicy?: (
    command: ReadRunWritingPolicyCommand,
  ) => Promise<RunWritingPolicyProjection | undefined>;
  /**
   * The job requirements a run was judged against, read from its context snapshot, so a
   * coverage view can name each requirement instead of its id. `undefined` when nothing is
   * recorded, as for `readIndependentReview`.
   */
  readonly readRunRequirements?: (
    command: StatusCommand,
  ) => Promise<readonly RunRequirementText[] | undefined>;
  /**
   * The evidence mode a run recorded when it was sent: full source with its chunk count, or a
   * fallback to retrieval with the reason. `undefined` for retrieval runs, which record nothing.
   */
  readonly readRunEvidenceMode?: (command: StatusCommand) => Promise<RunEvidenceMode | undefined>;
  /** What the run's latest author step was sent; `undefined` for runs that recorded none. */
  readonly readRunAuthorInput?: (command: StatusCommand) => Promise<RunAuthorInput | undefined>;
  /** The application plan a run made before drafting; `undefined` for runs that did not plan. */
  readonly readRunApplicationPlan?: (
    command: StatusCommand,
  ) => Promise<RunApplicationPlan | undefined>;
  /** The plan, each round's findings and the prompt versions a run recorded (#3391). */
  readonly readRunRecord?: (command: RunRecordCommand) => Promise<RunRecord | undefined>;
  readonly readRunCvSelection?: (
    command: RunRecordCommand,
  ) => Promise<RunCvSelectionDetails | undefined>;
  /** The author and critic models a run was configured with; `undefined` without a context. */
  readonly readRunModels?: (command: StatusCommand) => Promise<RunModels | undefined>;
  /**
   * Several runs as a run list shows them, in one store read; `undefined` when the store cannot,
   * so the caller reads each run whole.
   */
  readonly readRunListRows?: (
    command: RunListRowsCommand,
  ) => Promise<readonly RunListRow[] | undefined>;
  /** Which retrieved evidence each author call cited, from the saved run alone (#2010). */
  readonly readRunEvidenceUsage?: (command: StatusCommand) => Promise<RunEvidenceUsage | undefined>;
  /** Which evidence supports each requirement, from the run's evidence map (#3009). */
  readonly readRunRequirementEvidence?: (
    command: StatusCommand,
  ) => Promise<RunRequirementEvidence | undefined>;
  /**
   * The requirements brief and career profile version a run recorded when it started;
   * `undefined` without a context.
   */
  readonly readRunInputs?: (command: StatusCommand) => Promise<RunInputs | undefined>;
  /**
   * The review of one run: its draft with the candidate's edits, its findings with their
   * decisions, and its recorded readiness; `undefined` for an unknown run. The hosted driver
   * offers it; the desktop builds its own review from `status`.
   */
  readonly readRunReview?: (command: RunReviewCommand) => Promise<RunReview | undefined>;
  /**
   * Saves changes a person accepted one by one as a new profile version whose evidence takes in
   * the statements the changed facts cite. The hosted driver offers it.
   */
  readonly saveAcceptedProfileChanges?: (
    command: SaveAcceptedProfileChangesCommand,
  ) => Promise<CanonicalCandidateProfileVersionRecord>;
  /**
   * Writes one application bundle from a desktop workspace into this workspace (ADR 0011, D12).
   * The hosted driver offers it.
   */
  readonly importApplicationBundle?: (
    command: ImportApplicationBundleCommand,
  ) => Promise<ImportApplicationBundleResult>;
  /**
   * Lifts the person's pause without executing, for a service whose workers resume runs in the
   * background; `resume` lifts it and executes in one call. The hosted driver offers it.
   */
  readonly releasePause?: (command: ReleasePauseCommand) => Promise<RunSnapshot>;
  /**
   * Extracts a brief saved without extraction from the job text its application keeps, at the
   * version it was queued for, as the worker does for a live hosted brief. The hosted driver
   * offers it.
   */
  readonly extractApplicationBrief?: (
    command: ExtractApplicationBriefCommand,
  ) => Promise<ApplicationBriefExtractionResult>;
  /**
   * Keeps the text an application's approved job page gave when it was fetched, for the worker's
   * extraction. The hosted driver offers it.
   */
  readonly recordApplicationJobPage?: (command: RecordApplicationJobPageCommand) => Promise<void>;
  /** Gives a created application a new job description. The hosted driver offers it. */
  readonly replaceApplicationJob?: (command: ReplaceApplicationJobCommand) => Promise<void>;
  /** A run's completed, verifiable exports, newest first. The hosted driver offers it. */
  readonly listRunExports?: (command: RunExportsCommand) => Promise<readonly RunExport[]>;
  /** One export's document, verified against its recorded checksum. The hosted driver offers it. */
  readonly readRunExport?: (command: RunExportContentCommand) => Promise<RunExportContent>;
  /**
   * An approved run's export rendered for preview, saved nowhere (#2497). The hosted driver
   * offers it.
   */
  readonly previewExport?: (command: ExportPreviewCommand) => Promise<ExportPreview>;
  /**
   * The evidence a run started now would send, decided as the start decides it but without
   * starting a run or calling a provider; `undefined` without a candidate knowledge selection.
   */
  readonly previewEvidenceMode?: (
    command: EvidenceModePreviewCommand,
  ) => Promise<EvidenceModePreview | undefined>;
  /** Job applications inside the workspace (ADR 0010); the default one is always listed first. */
  readonly createApplication?: (command: CreateApplicationCommand) => Promise<ApplicationView>;
  readonly listApplications?: (
    command: ListApplicationsCommand,
  ) => Promise<readonly ApplicationView[]>;
  readonly getApplication?: (
    command: GetApplicationCommand,
  ) => Promise<ApplicationView | undefined>;
  /** Imports another workspace as an application of this one; the source is left untouched. */
  readonly importApplication?: (
    command: ImportApplicationCommand,
  ) => Promise<ImportedApplicationView>;
  /** Hides an application from the main list, or restores it; nothing it holds changes. */
  readonly archiveApplication?: (command: ArchiveApplicationCommand) => Promise<ApplicationView>;
  /** Renames an application, including the default one, and records the name as chosen. */
  readonly renameApplication?: (command: RenameApplicationCommand) => Promise<ApplicationView>;
  /** Deletes a created application that holds no run, brief or export. */
  readonly deleteApplication?: (command: DeleteApplicationCommand) => Promise<void>;
  /** Folders that group applications on Home; one level, one folder per application. */
  readonly listApplicationFolders?: (
    command: ListApplicationFoldersCommand,
  ) => Promise<readonly ApplicationFolderView[]>;
  readonly createApplicationFolder?: (
    command: CreateApplicationFolderCommand,
  ) => Promise<ApplicationFolderView>;
  readonly renameApplicationFolder?: (
    command: RenameApplicationFolderCommand,
  ) => Promise<ApplicationFolderView>;
  /** Deletes a folder; its applications stay, in no folder. */
  readonly deleteApplicationFolder?: (
    command: DeleteApplicationFolderCommand,
  ) => Promise<DeleteApplicationFolderResult>;
  /** Puts an application in a folder, or in none with a null folder id. */
  readonly moveApplication?: (command: MoveApplicationCommand) => Promise<ApplicationView>;
  /** Sets or clears the model pair a created application's new runs use. */
  readonly setApplicationModels?: (
    command: SetApplicationModelsCommand,
  ) => Promise<ApplicationView>;
  /** Sets or clears the document language a created application's new runs write in. */
  readonly setApplicationLanguage?: (
    command: SetApplicationLanguageCommand,
  ) => Promise<ApplicationView>;
  /** Uses one of an application's runs for approval and export; records why, when given. */
  readonly chooseApplicationRun?: (
    command: ChooseApplicationRunCommand,
  ) => Promise<ApplicationView>;
  /** Shrinks the workspace's run history behind a verified backup; see `compactWorkspaceHistory`. */
  readonly compactHistory?: (command: CompactHistoryCommand) => Promise<CompactHistoryResult>;
}

export interface ApplicationService extends ApplicationDriver {
  /** The application service always offers applications (ADR 0010), unlike a bare driver. */
  readonly createApplication: (command: CreateApplicationCommand) => Promise<ApplicationView>;
  readonly listApplications: (
    command: ListApplicationsCommand,
  ) => Promise<readonly ApplicationView[]>;
  readonly getApplication: (command: GetApplicationCommand) => Promise<ApplicationView | undefined>;
  readonly requestAdjudicatedRevision: (
    command: RequestAdjudicatedRevisionCommand,
    io?: ApplicationIo,
  ) => Promise<RunSnapshot>;
}

const defaultIo: ApplicationIo = { write: () => undefined };

function requireRoot(root: string): string {
  if (root.trim() === "") throw new Error("Application workspace root is required.");
  return root;
}

function requireApplicationApi<Method>(method: Method | undefined): Method {
  if (method === undefined)
    throw new Error("This application driver does not support applications.");
  return method;
}

function normalizeIo(io: ApplicationIo | undefined): ApplicationIo {
  return io ?? defaultIo;
}

/**
 * Creates the adapter-neutral application boundary shared by CLI and desktop.
 * Drivers own filesystem, storage, provider, and native-runtime details.
 */
export function createApplicationService(driver: ApplicationDriver): ApplicationService {
  const service: ApplicationService = {
    initialize: async (command, io) =>
      driver.initialize({ ...command, root: requireRoot(command.root) }, normalizeIo(io)),
    readWorkspace: async (root) => driver.readWorkspace(requireRoot(root)),
    reconfigureModels: async (command, io) =>
      driver.reconfigureModels({ ...command, root: requireRoot(command.root) }, normalizeIo(io)),
    configureAutopilot: async (command, io) => {
      if (driver.configureAutopilot === undefined) {
        throw new Error("This application driver cannot configure autopilot.");
      }
      return driver.configureAutopilot(
        { ...command, root: requireRoot(command.root) },
        normalizeIo(io),
      );
    },
    configureRunBudget: async (command, io) => {
      if (driver.configureRunBudget === undefined) {
        throw new Error("This application driver cannot configure the run budget.");
      }
      return driver.configureRunBudget(
        { ...command, root: requireRoot(command.root) },
        normalizeIo(io),
      );
    },
    configureWritingPolicy: async (command, io) =>
      driver.configureWritingPolicy(
        { ...command, root: requireRoot(command.root) },
        normalizeIo(io),
      ),
    getWritingPolicy: async (command) =>
      driver.getWritingPolicy === undefined
        ? undefined
        : driver.getWritingPolicy({ ...command, root: requireRoot(command.root) }),
    listWritingPolicyVersions: async (command) =>
      driver.listWritingPolicyVersions === undefined
        ? []
        : driver.listWritingPolicyVersions({ ...command, root: requireRoot(command.root) }),
    configureKnowledgeSelection: async (command, io) =>
      driver.configureKnowledgeSelection(
        { ...command, root: requireRoot(command.root) },
        normalizeIo(io),
      ),
    begin: async (command, io) =>
      driver.begin({ ...command, root: requireRoot(command.root) }, normalizeIo(io)),
    start: async (command, io) =>
      driver.start({ ...command, root: requireRoot(command.root) }, normalizeIo(io)),
    resume: async (command, io) =>
      driver.resume({ ...command, root: requireRoot(command.root) }, normalizeIo(io)),
    requestAdjudicatedRevision: async (command, io) => {
      const normalizedCommand = { ...command, root: requireRoot(command.root) };
      if (driver.requestAdjudicatedRevision === undefined) {
        throw new Error(
          "Adjudicated revision staging is not available in this application driver.",
        );
      }
      return driver.requestAdjudicatedRevision(normalizedCommand, normalizeIo(io));
    },
    lifecycle: async (command, io) =>
      driver.lifecycle({ ...command, root: requireRoot(command.root) }, normalizeIo(io)),
    status: async (command, io) =>
      driver.status({ ...command, root: requireRoot(command.root) }, normalizeIo(io)),
    createOpportunity: async (command) =>
      driver.createOpportunity({ ...command, root: requireRoot(command.root) }),
    getOpportunity: async (command) =>
      driver.getOpportunity({ ...command, root: requireRoot(command.root) }),
    listOpportunityVersions: async (command) =>
      driver.listOpportunityVersions({ ...command, root: requireRoot(command.root) }),
    editOpportunity: async (command) =>
      driver.editOpportunity({ ...command, root: requireRoot(command.root) }),
    reviewOpportunity: async (command) =>
      driver.reviewOpportunity({ ...command, root: requireRoot(command.root) }),
    deriveCanonicalCandidateProfile: async (command) =>
      driver.deriveCanonicalCandidateProfile({ ...command, root: requireRoot(command.root) }),
    getCanonicalCandidateProfile: async (command) =>
      driver.getCanonicalCandidateProfile({ ...command, root: requireRoot(command.root) }),
    listCanonicalCandidateProfileVersions: async (command) =>
      driver.listCanonicalCandidateProfileVersions({ ...command, root: requireRoot(command.root) }),
    buildAccomplishmentLedger: async (command) =>
      requireApplicationApi(driver.buildAccomplishmentLedger)({
        ...command,
        root: requireRoot(command.root),
      }),
    estimateCanonicalCandidateProfileDerivation: async (command) =>
      requireApplicationApi(driver.estimateCanonicalCandidateProfileDerivation)({
        ...command,
        root: requireRoot(command.root),
      }),
    getCandidateProfileFreshness: async (command) =>
      requireApplicationApi(driver.getCandidateProfileFreshness)({
        ...command,
        root: requireRoot(command.root),
      }),
    editCanonicalCandidateProfile: async (command) =>
      driver.editCanonicalCandidateProfile({ ...command, root: requireRoot(command.root) }),
    reviewCanonicalCandidateProfile: async (command) =>
      driver.reviewCanonicalCandidateProfile({ ...command, root: requireRoot(command.root) }),
    export: async (command, io) =>
      driver.export({ ...command, root: requireRoot(command.root) }, normalizeIo(io)),
    latestExportPath: async (command) =>
      driver.latestExportPath({ ...command, root: requireRoot(command.root) }),
    queryEvidence: async (command, io) =>
      driver.queryEvidence({ ...command, root: requireRoot(command.root) }, normalizeIo(io)),
    inspectEvidenceRetrieval: async (command, io) =>
      driver.inspectEvidenceRetrieval(
        { ...command, root: requireRoot(command.root) },
        normalizeIo(io),
      ),
    recordReviewDecision: async (command) =>
      driver.recordReviewDecision({ ...command, root: requireRoot(command.root) }),
    readIndependentReview: async (command) =>
      driver.readIndependentReview({ ...command, root: requireRoot(command.root) }),
    readRunWritingPolicy: async (command) =>
      driver.readRunWritingPolicy === undefined
        ? undefined
        : driver.readRunWritingPolicy({ ...command, root: requireRoot(command.root) }),
    readRunRequirements: async (command) =>
      driver.readRunRequirements === undefined
        ? undefined
        : driver.readRunRequirements({ ...command, root: requireRoot(command.root) }),
    readRunEvidenceMode: async (command) =>
      driver.readRunEvidenceMode === undefined
        ? undefined
        : driver.readRunEvidenceMode({ ...command, root: requireRoot(command.root) }),
    readRunAuthorInput: async (command) =>
      driver.readRunAuthorInput === undefined
        ? undefined
        : driver.readRunAuthorInput({ ...command, root: requireRoot(command.root) }),
    readRunApplicationPlan: async (command) =>
      driver.readRunApplicationPlan === undefined
        ? undefined
        : driver.readRunApplicationPlan({ ...command, root: requireRoot(command.root) }),
    readRunRecord: async (command) =>
      driver.readRunRecord === undefined
        ? undefined
        : driver.readRunRecord({ ...command, root: requireRoot(command.root) }),
    readRunCvSelection: async (command) =>
      driver.readRunCvSelection === undefined
        ? undefined
        : driver.readRunCvSelection({ ...command, root: requireRoot(command.root) }),
    readRunModels: async (command) =>
      driver.readRunModels === undefined
        ? undefined
        : driver.readRunModels({ ...command, root: requireRoot(command.root) }),
    readRunListRows: async (command) =>
      driver.readRunListRows === undefined
        ? undefined
        : driver.readRunListRows({ ...command, root: requireRoot(command.root) }),
    readRunEvidenceUsage: async (command) =>
      driver.readRunEvidenceUsage === undefined
        ? undefined
        : driver.readRunEvidenceUsage({ ...command, root: requireRoot(command.root) }),
    readRunRequirementEvidence: async (command) =>
      driver.readRunRequirementEvidence === undefined
        ? undefined
        : driver.readRunRequirementEvidence({ ...command, root: requireRoot(command.root) }),
    readRunInputs: async (command) =>
      driver.readRunInputs === undefined
        ? undefined
        : driver.readRunInputs({ ...command, root: requireRoot(command.root) }),
    releasePause: async (command) => {
      if (driver.releasePause === undefined)
        throw new CliUserError("This application driver resumes runs itself; use resume.");
      return driver.releasePause({ ...command, root: requireRoot(command.root) });
    },
    extractApplicationBrief: async (command) => {
      if (driver.extractApplicationBrief === undefined)
        throw new CliUserError("This application driver extracts briefs as it saves them.");
      return driver.extractApplicationBrief({ ...command, root: requireRoot(command.root) });
    },
    recordApplicationJobPage: async (command) => {
      if (driver.recordApplicationJobPage === undefined)
        throw new CliUserError("This application driver fetches a job page as it extracts it.");
      return driver.recordApplicationJobPage({ ...command, root: requireRoot(command.root) });
    },
    replaceApplicationJob: async (command) => {
      if (driver.replaceApplicationJob === undefined)
        throw new CliUserError("Replacing an application's job is not available here.");
      return driver.replaceApplicationJob({ ...command, root: requireRoot(command.root) });
    },
    listRunExports: async (command) =>
      driver.listRunExports === undefined
        ? []
        : driver.listRunExports({ ...command, root: requireRoot(command.root) }),
    readRunExport: async (command) => {
      if (driver.readRunExport === undefined)
        throw new CliUserError("This application driver keeps exports as local files.");
      return driver.readRunExport({ ...command, root: requireRoot(command.root) });
    },
    previewExport: async (command) => {
      if (driver.previewExport === undefined)
        throw new CliUserError("This application driver does not preview exports.");
      return driver.previewExport({ ...command, root: requireRoot(command.root) });
    },
    readRunReview: async (command) =>
      driver.readRunReview === undefined
        ? undefined
        : driver.readRunReview({ ...command, root: requireRoot(command.root) }),
    saveAcceptedProfileChanges: async (command) => {
      if (driver.saveAcceptedProfileChanges === undefined)
        throw new CliUserError("This application driver does not accept suggested changes.");
      return driver.saveAcceptedProfileChanges({ ...command, root: requireRoot(command.root) });
    },
    importApplicationBundle: async (command) => {
      if (driver.importApplicationBundle === undefined)
        throw new CliUserError("This application driver does not import application bundles.");
      return driver.importApplicationBundle({ ...command, root: requireRoot(command.root) });
    },
    previewEvidenceMode: async (command) =>
      driver.previewEvidenceMode === undefined
        ? undefined
        : driver.previewEvidenceMode({ ...command, root: requireRoot(command.root) }),
    createApplication: async (command) =>
      requireApplicationApi(driver.createApplication)({
        ...command,
        root: requireRoot(command.root),
      }),
    listApplications: async (command) =>
      requireApplicationApi(driver.listApplications)({
        ...command,
        root: requireRoot(command.root),
      }),
    getApplication: async (command) =>
      requireApplicationApi(driver.getApplication)({ ...command, root: requireRoot(command.root) }),
    importApplication: async (command) =>
      requireApplicationApi(driver.importApplication)({
        ...command,
        root: requireRoot(command.root),
      }),
    archiveApplication: async (command) =>
      requireApplicationApi(driver.archiveApplication)({
        ...command,
        root: requireRoot(command.root),
      }),
    renameApplication: async (command) =>
      requireApplicationApi(driver.renameApplication)({
        ...command,
        root: requireRoot(command.root),
      }),
    deleteApplication: async (command) =>
      requireApplicationApi(driver.deleteApplication)({
        ...command,
        root: requireRoot(command.root),
      }),
    listApplicationFolders: async (command) =>
      requireApplicationApi(driver.listApplicationFolders)({
        ...command,
        root: requireRoot(command.root),
      }),
    createApplicationFolder: async (command) =>
      requireApplicationApi(driver.createApplicationFolder)({
        ...command,
        root: requireRoot(command.root),
      }),
    renameApplicationFolder: async (command) =>
      requireApplicationApi(driver.renameApplicationFolder)({
        ...command,
        root: requireRoot(command.root),
      }),
    deleteApplicationFolder: async (command) =>
      requireApplicationApi(driver.deleteApplicationFolder)({
        ...command,
        root: requireRoot(command.root),
      }),
    moveApplication: async (command) =>
      requireApplicationApi(driver.moveApplication)({
        ...command,
        root: requireRoot(command.root),
      }),
    setApplicationModels: async (command) =>
      requireApplicationApi(driver.setApplicationModels)({
        ...command,
        root: requireRoot(command.root),
      }),
    setApplicationLanguage: async (command) =>
      requireApplicationApi(driver.setApplicationLanguage)({
        ...command,
        root: requireRoot(command.root),
      }),
    chooseApplicationRun: async (command) =>
      requireApplicationApi(driver.chooseApplicationRun)({
        ...command,
        root: requireRoot(command.root),
      }),
    compactHistory: async (command) =>
      requireApplicationApi(driver.compactHistory)({ ...command, root: requireRoot(command.root) }),
  };
  return Object.freeze(service);
}

export * from "./accomplishment-ledger-build.js";
export {
  type ApplicationBriefExtractionOutcome,
  type ApplicationBriefExtractionResult,
  type ExtractApplicationBriefCommand,
  extractApplicationBrief,
} from "./application-brief-extraction.js";
export * from "./application-bundle.js";
export * from "./application-bundle-import.js";
export * from "./application-folders.js";
export {
  type RecordApplicationJobPageCommand,
  type ReplaceApplicationJobCommand,
  recordApplicationJobPage,
  replaceApplicationJob,
} from "./application-job-page.js";
export * from "./candidate-profile.js";
export * from "./candidate-profile-derivation.js";
export * from "./candidate-profile-derivation-estimate.js";
export { userFixableProfileDerivationMessage } from "./candidate-profile-derivation-messages.js";
export * from "./candidate-profile-extraction.js";
export * from "./candidate-profile-freshness.js";
export * from "./candidate-profile-persistence.js";
export type {
  CanonicalProfileExtractionProgress,
  CanonicalProfileExtractionProgressListener,
} from "./canonical-profile-extraction-progress.js";
export * from "./chosen-run.js";
export * from "./content-screening.js";
export {
  activateDefaultWritingPolicy,
  activateWritingPolicyContent,
  defaultWritingPolicyContent,
  withDefaultWritingPolicy,
} from "./default-writing-policy.js";
export * from "./deployment-auth-mode.js";
export * from "./desktop-workspace-bundles.js";
export * from "./embedding-model-install.js";
export {
  type EvidenceModePreview,
  type EvidenceModePreviewCommand,
  previewEvidenceMode,
} from "./evidence-mode-preview.js";
export { exportLengthWarningPrefix } from "./export-document.js";
export {
  type ExportPreview,
  type ExportPreviewCommand,
  previewRunExport,
} from "./export-preview.js";
export { ExportRenderingQaError, failedRenderingQaChecks } from "./export-qa.js";
export { environmentCredentialResolver } from "./glm-provider-routing.js";
export * from "./history-compaction.js";
export {
  createHostedApplicationDriver,
  type HostedApplicationDriverOptions,
  hostedDriverMethods,
} from "./hosted-driver.js";
export * from "./hosted-knowledge-intake.js";
export * from "./hosted-knowledge-source-file.js";
export * from "./hosted-sensitivity-rules.js";
export * from "./job-description-file.js";
export * from "./knowledge-base.js";
export * from "./knowledge-source-dedupe.js";
export type { KnowledgeStoreOpener } from "./knowledge-store-opener.js";
export * from "./legacy-evidence-migration.js";
export { RunHistoryNotReadyError } from "./lifecycle-decision.js";
export * from "./local.js";
export * from "./local-endpoint.js";
export type { AnthropicRouteFactory } from "./local-provider-adapter.js";
export { JobRequirementUserError, localJobRequirements } from "./local-requirements.js";
export type { StorageFactory } from "./local-storage-factory.js";
export * from "./opportunity-brief.js";
export * from "./opportunity-extraction.js";
export * from "./opportunity-intake.js";
export * from "./opportunity-persistence.js";
export { providerAuthModesFromEnvironment } from "./provider-auth-environment.js";
export { catalogModelPricing } from "./provider-model-pricing.js";
export * from "./pull-request-sensitivity.js";
export * from "./rejected-author-capture-summary.js";
export * from "./rejected-author-replay.js";
export * from "./rejected-author-replay-summary.js";
export * from "./requirement-achievement-plan.js";
export { RunActionError, type RunActionErrorCode } from "./run-action-error.js";
export type { RunApplicationPlan } from "./run-application-plan.js";
export { readRunApplicationPlan } from "./run-application-plan-read.js";
export {
  parseRunAuthorInputPayload,
  type RunAuthorInput,
  summarizeAuthorInput,
} from "./run-author-input.js";
export { readRunAuthorInput } from "./run-author-input-read.js";
export * from "./run-budget-ceiling.js";
export type { RunRequirementText } from "./run-context-read.js";
export type {
  RunCvSelectionDetails,
  RunCvSelectionDetailsItem,
} from "./run-cv-selection-read.js";
export {
  parseRunEvidenceModePayload,
  type RunEvidenceMode,
  readRunEvidenceMode,
} from "./run-evidence-mode.js";
export {
  type RunEvidenceUsage,
  type RunEvidenceUsageCall,
  readRunEvidenceUsage,
  runEvidenceUsage,
} from "./run-evidence-usage.js";
export {
  hostedExportPath,
  listRunExports,
  type RunExport,
  type RunExportContent,
  type RunExportContentCommand,
  type RunExportsCommand,
  readRunExportContent,
} from "./run-exports.js";
export {
  type RunBriefInput,
  type RunInputs,
  type RunProfileInput,
  readRunInputs,
} from "./run-inputs-read.js";
export {
  type RunListRow,
  type RunListRowsCommand,
  readRunListRows,
  runListModels,
} from "./run-list-rows-read.js";
export {
  quarantinedRunMaterial,
  type RunMaterial,
  type RunMaterialQuarantineReaders,
  type RunMaterialScreeningReaders,
  unscreenedRunMaterial,
} from "./run-material-quarantine.js";
export { RunModelProfileError } from "./run-model-profiles.js";
export { type RunModelIdentity, type RunModels, readRunModels } from "./run-models-read.js";
export { currentRoundCoverageJudgement } from "./run-output.js";
export { type ReleasePauseCommand, releaseRunPause } from "./run-pause-release.js";
export {
  maximumRunQualityCodes,
  meanReadiness,
  type RunQuality,
  type RunQualityCount,
  type RunQualityCoverage,
  type RunQualityFindings,
  type RunQualityInput,
  type RunQualityReadiness,
  reachedQualityState,
  runQuality,
  runQualitySpanAttributes,
} from "./run-quality.js";
export { type RunRecordCommand, readRunRecord } from "./run-record-read.js";
export {
  readRunRequirementEvidence,
  runRequirementEvidence,
} from "./run-requirement-evidence-read.js";
export {
  type RunReview,
  type RunReviewApprovalCheck,
  type RunReviewBlock,
  type RunReviewClaim,
  type RunReviewCommand,
  type RunReviewDraft,
  type RunReviewFinding,
  type RunReviewReadiness,
  type RunReviewSection,
  readRunReview,
} from "./run-review.js";
export { type RunStepRoute, runStepRoutes } from "./run-routes.js";
export { runUsage, summarizeUsage, type UsageLine, type UsageSummary } from "./run-usage.js";
export * from "./semantic-candidate-knowledge-retrieval.js";
export * from "./semantic-coverage-candidates.js";
export * from "./sensitive-knowledge-consent.js";
export * from "./sensitive-knowledge-consent-service.js";
export * from "./server-import-backup.js";
export * from "./source-evidence-kind-service.js";
export * from "./source-sensitivity-service.js";
export { unprofiledModelPricing } from "./unprofiled-model-pricing.js";
export * from "./user-data-root.js";
export * from "./workspace-application-import.js";
export * from "./workspace-applications.js";
export * from "./workspace-evidence-mode.js";
export * from "./workspace-evidence-mode-service.js";
export * from "./workspace-model-profile-selection.js";
export * from "./workspace-model-profile-selection-service.js";
export * from "./workspace-retrieval-mode.js";
export * from "./workspace-retrieval-mode-service.js";
export { maximumWritingPolicyBytes } from "./writing-policy-file.js";
