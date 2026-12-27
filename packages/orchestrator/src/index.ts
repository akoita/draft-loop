import { traceAdjudicatedRevision } from "@draft-loop/artifacts";
import {
  type ContextSnapshot,
  type RetrievalOptions,
  type RetrievalPort,
  type ScoredEvidenceChunk,
  SemanticValidationError,
  validateContextSnapshotInput,
  type WorkflowState,
  type Workspace,
} from "@draft-loop/domain";
import {
  type BuiltIndependentReadinessReport,
  evaluateReadiness,
  type ReadinessEvaluation,
  type ReadinessScoreVector,
} from "@draft-loop/evaluations";
import {
  type AdjudicatedRevisionAttribution,
  type AdjudicatedRevisionEffectOverride,
  type AdjudicatedRevisionTrace,
  type ApplicationReadinessStoppingDecision,
  type AuthorAdjudicationDecisionInput,
  type AuthorAdjudicationPlan,
  adjudicatedRevisionEffectOverrideSchema,
  adjudicatedRevisionTraceSchema,
  authorAdjudicationDecisionInputSchema,
  authorAdjudicationPlanSchema,
  type DraftArtifact,
  draftArtifactSchema,
  type IndependentReadinessReport,
  independentReadinessReportSchema,
  type RevisionFindingClassification,
  type WorkspaceInput,
} from "@draft-loop/schemas";
import {
  type ApplicationPlan,
  type ApplicationPlanState,
  guidingApplicationPlan,
} from "@draft-loop/schemas/application-plan";
import type {
  AuditEventInput,
  JsonValue,
  RunSnapshotRecordInput,
  StoragePort,
} from "@draft-loop/storage";
import {
  applyCoverageJudgements,
  type CoverageJudgement,
  type CoverageJudgementRequest,
  type CoverageJudgementSummary,
  criticReportedGapIds,
  judgedCoveredRequirementIds,
  type RequirementCoverageAssessment,
  type ValidationCategory,
  type ValidationIssue,
  validateDraftArtifact,
  withoutJudgedUncoveredFindings,
  withWordMatchGapsConfirmed,
} from "@draft-loop/validation";
import { buildAuthorAdjudicationPlan } from "./adjudication.js";
import {
  type ApplicationPlanner,
  advanceApplicationPlan,
  needsApplicationPlan,
  planStepFailureCall,
  planStepFailureRole,
} from "./application-plan.js";
import {
  type AuthorRetryCorrection,
  buildAuthorRetryCorrections,
} from "./author-retry-feedback.js";
import { canResumeFailedStep } from "./automatic-retry.js";
import { autopilotConflicts, autopilotDecision, hasAutopilotConflict } from "./autopilot.js";
import { cacheTokens } from "./cache-tokens.js";
import { callCostBudgetReason, remainingCostField } from "./call-cost-budget.js";
import {
  activeCandidateDirection,
  type CandidateDirection,
  normalizeCandidateDirectionText,
} from "./candidate-direction.js";
import {
  applyCandidateEdits,
  type CandidateBlockAddition,
  type CandidateBlockEdit,
} from "./candidate-edits.js";
import { notBefore, notBeforeWithinClockStep } from "./causal-timestamp.js";
import {
  assessConsensus,
  type FindingDecisionEntry,
  findingDecisionsFromPayloads,
  settledFindingCheck,
} from "./consensus-stop.js";
import {
  continuedBeforeDraft,
  type DraftContinuation,
  type DraftContinuationOffer,
} from "./draft-continuation.js";
import { stoppedWithoutDraft } from "./draftless-stop.js";
import { droppedCoverageFindings } from "./dropped-coverage.js";
import {
  activateDurationAccounting,
  createDurationAccounting,
  type DurationAccounting,
  retakeDurationAccounting,
  settleDurationAccounting,
  settleDurationAccountingFromOutside,
} from "./duration-accounting.js";
import { type ExtraRound, withExtraRound, withRunExtras } from "./extra-round.js";
import { failedAttemptCost } from "./failed-attempt-cost.js";
import { type FailedProviderCall, failedProviderCall } from "./failed-provider-call.js";
import {
  type AppliedRevisionEdit,
  attributeRevision,
  classifyRevisionFindings,
} from "./finding-attribution.js";
import {
  type EarlierReviews,
  earlierReviews,
  type PointReply,
  type ReviewVerdict,
  reviewAgreement,
  rubricAfterVerdict,
} from "./review-agreement.js";
import { revisionBudgetReason, revisionTimeReason } from "./revision-budget.js";
import { refusalFor, revisionRefusalText, runBudgetReason } from "./revision-refusal.js";
import {
  type RunEventAuditStorage,
  runEventAuditRecords,
  runEventAuditType,
} from "./run-event-reads.js";
import { parsedRunSnapshot } from "./run-snapshot-parse-cache.js";

export { omissionEvidenceId } from "./omission-finding-target.js";
export { enableParsedRunSnapshotCache } from "./run-snapshot-parse-cache.js";

import {
  earlierBestVersion,
  evaluationBefore,
  keptVersionDetails,
  numberedAfterPassedOver,
  type PassedOverVersion,
  roundBefore,
  roundsUsed,
  settledOnBestVersion,
  withRoundBefore,
} from "./kept-version.js";
import { lostCoverageFindings, previousRoundDraft } from "./lost-coverage.js";
import { withCarriedOmissionBlocking } from "./omission-carry.js";
import { RunHeldByPersonError, runVersion, unseenPersonHold } from "./person-hold.js";
import {
  type ApprovedArtifactBinding,
  approvedArtifactBinding,
  assertExactApprovedArtifact,
  buildApplicationReadinessStoppingDecision,
  readinessOverrideRationale,
} from "./readiness.js";
import { type RetrievedEvidenceRef, retrievedEvidenceRefs } from "./retrieved-evidence-refs.js";
import {
  previousRoundCoverageAssessments,
  type RevisionRequirementCoverage,
  revisionRequirementCoverage,
} from "./revision-coverage.js";
import {
  createSnapshotReferenceCache,
  executionStorageKey,
  resolveSnapshotPayload,
  slimSnapshotPayload,
  slimSnapshotWritesDefault,
} from "./run-snapshot-slim.js";
import {
  executionSpanAttributes,
  noopRunTracer,
  type RunSpan,
  type RunTracer,
  revisionSpanAttributes,
} from "./run-tracing.js";
import { RunTransitionError } from "./run-transition-error.js";

export type RunState = WorkflowState | "provider-error";
export {
  type ApplicationPlanner,
  type ApplicationPlanRequest,
  advanceApplicationPlan,
  needsApplicationPlan,
  type PlanRevisionOutcome,
} from "./application-plan.js";
export type { AuthorRetryCorrection, AuthorRetryCorrectionKind } from "./author-retry-feedback.js";
export {
  applyCandidateEdits,
  CANDIDATE_ADDITION_RATIONALE,
  CANDIDATE_EDIT_RATIONALE,
  CANDIDATE_EDIT_VERSION_SUFFIX,
  type CandidateBlockAddition,
  type CandidateBlockEdit,
  candidateAddedBlockId,
  candidateAddedBlockIds,
  candidateEditedBlockIds,
} from "./candidate-edits.js";
export { COVERAGE_BLOCK_DROPPED_CODE, droppedCoverageFindings } from "./dropped-coverage.js";
export {
  type AppliedRevisionEdit,
  attributeRevision,
  classifyRevisionFindings,
  findingIdentity,
  normalizeFindingCode,
} from "./finding-attribution.js";
export { COVERAGE_LOST_CODE, lostCoverageFindings } from "./lost-coverage.js";
export { type RetrievedEvidenceRef, retrievedEvidenceRefs } from "./retrieved-evidence-refs.js";
export type { RevisionRequirementCoverage } from "./revision-coverage.js";
export {
  contentFreeSpanAttributes,
  createMemoryRunTracer,
  genAiSemanticConventionsVersion,
  noopRunTracer,
  type RecordedRunSpan,
  type RunSpan,
  type RunSpanAttributes,
  type RunSpanName,
  type RunTracer,
} from "./run-tracing.js";
export type OrchestrationStep = "author" | "critic" | "revision" | null;
export type ApprovalStatus = "pending" | "approved" | "rejected";
export type ExecutionStatus = "completed" | "failed";

export interface RunBudget {
  readonly maxRounds: number;
  readonly maxCostUsd?: number;
  readonly maxDurationMs?: number;
}

export interface CritiqueFinding {
  readonly id: string;
  readonly code: string;
  readonly category: ValidationCategory;
  readonly severity: "error" | "warning";
  readonly message: string;
  readonly claimId?: string;
  readonly sectionId?: string;
  readonly requirementId?: string;
}

export interface Critique {
  readonly findings: readonly CritiqueFinding[];
  /** Verdicts for the requested coverage judgements; absent until a critic answers them. */
  readonly coverageJudgements?: readonly CoverageJudgement[];
  /** Which coverage-judgement instructions the critic saw; present only when they were sent. */
  readonly coverageJudgementInstructionsVersion?: string;
  /** Whether the critic would send the CV as it is; the rounds then last until it would (#4254). */
  readonly verdict?: ReviewVerdict;
}

export type { CoverageJudgement, CoverageJudgementRequest };

/** Durable, provider-independent state for one adjudicated revision request. */
export interface AdjudicationRuntimeState {
  readonly report: IndependentReadinessReport;
  readonly plan: AuthorAdjudicationPlan;
  readonly acceptedEffectOverrides: readonly AdjudicatedRevisionEffectOverride[];
  readonly trace: AdjudicatedRevisionTrace | null;
  /** Null unless this state is the pending carrier for the current revision. */
  readonly pendingRevisionRound: number | null;
}

export interface RequestAdjudicatedRevisionInput {
  readonly report: IndependentReadinessReport | BuiltIndependentReadinessReport;
  readonly decisions: readonly AuthorAdjudicationDecisionInput[];
  readonly acceptedEffectOverrides?: readonly AdjudicatedRevisionEffectOverride[];
}

/** A provider call's fallback: the primary route it left and the listed cause (ADR 0011, D5). */
export interface RouteFallbackRecord {
  readonly from: string;
  readonly cause: string;
}

/**
 * A Claude call that Claude declined and its fallback model answered instead (#3120). The
 * execution's own provider and model are the fallback's; this names the model that declined.
 */
export interface RefusalFallbackRecord {
  readonly fromModel: string;
  /** The refusal's category token, such as `cyber`; null when Claude gave none. */
  readonly category: string | null;
  /** True when Claude credited the declined call, so only the retry was billed in full. */
  readonly credit: boolean;
}

/** The critic the run switched away from after a provider error it could not wait out (#3122). */
export interface CriticFallbackRecord {
  readonly fromProvider: string;
  readonly fromModel: string;
  readonly errorClass: string;
  /** The round whose critic call failed first. */
  readonly round: number;
}

export interface AgentExecution<T> {
  readonly output: T;
  readonly provider: string;
  /** The endpoint that served the call, such as `vertex-ai`; absent when the agent reports none. */
  readonly route?: string;
  /** Where the call came from when it fell back from its primary route, and why. */
  readonly routeFallback?: RouteFallbackRecord;
  /** Present when a fallback critic served the call in place of the configured one. */
  readonly criticFallback?: CriticFallbackRecord;
  /** Present when Claude declined the call and the fallback model answered it (#3120). */
  readonly refusalFallback?: RefusalFallbackRecord;
  readonly modelId: string;
  readonly providerRequestId: string | null;
  readonly outputChecksum: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
  /** Input tokens the provider read from its prompt cache; absent when the provider reports none. */
  readonly cachedInputTokens?: number;
  /** Input tokens the provider wrote to its prompt cache; absent when the provider reports none. */
  readonly cacheWriteInputTokens?: number;
  readonly estimatedUsd: number | null;
  readonly completedAt: string;
  /**
   * Content-free deterministic findings about how the output was built, such
   * as ungrounded author content left out of the draft. They are added to the
   * draft's findings when the step completes.
   */
  readonly outputFindings?: readonly ValidationIssue[];
  /**
   * The edits of a targeted revision (#1112), when the author patched the draft instead of
   * rewriting it. They give the revision trace its attribution directly.
   */
  readonly appliedEdits?: readonly AppliedRevisionEdit[];
  /** What a revision answers to the points it was given, for the review that follows (#4254). */
  readonly pointReplies?: readonly PointReply[];
  /** How a revision was produced, recorded on the execution; absent for a first draft. */
  readonly revisionMode?: AuthorRevisionMode;
  /** Why a targeted revision's patch was not used, as a short content-free code (#2855). */
  readonly patchRejection?: string;
  /** How many edits of a used patch were left out because they failed on their own (#2846). */
  readonly droppedRevisionEdits?: number;
  /** Content-free sizes of a full author proposal and of what grounding kept (#3418). */
  readonly draftSizes?: AuthorDraftSizes;
}

export interface AuthorRequest {
  readonly executionId: string;
  readonly runId: string;
  readonly round: number;
  readonly context: ContextSnapshot;
  readonly currentArtifact: DraftArtifact | null;
  readonly findings: readonly ValidationIssue[];
  readonly pendingAdjudication?: Pick<
    AdjudicationRuntimeState,
    "report" | "plan" | "acceptedEffectOverrides"
  >;
  readonly retryFeedback?: AuthorRetryFeedback;
  /** The candidate's direction for this revision round, when they gave one. */
  readonly candidateDirection?: CandidateDirection;
  /** The reviewed application plan the draft follows; guidance, never evidence. */
  readonly applicationPlan?: ApplicationPlan;
  /** On a revision, the critic's judged coverage of the draft being revised; never empty. */
  readonly requirementCoverage?: readonly RevisionRequirementCoverage[];
  readonly retrievedEvidence?: readonly ScoredEvidenceChunk[];
  /** What the run may still spend; the agent refuses a call whose worst cost would pass it. */
  readonly remainingCostUsd?: number;
  readonly signal?: AbortSignal;
}

export interface CriticRequest {
  readonly executionId: string;
  readonly runId: string;
  readonly round: number;
  readonly context: ContextSnapshot;
  readonly artifact: DraftArtifact;
  readonly deterministicFindings: readonly ValidationIssue[];
  /** Requirements the critic is asked to judge against their candidate blocks. */
  readonly coverageJudgementRequests?: readonly CoverageJudgementRequest[];
  /** The candidate's direction for this round, so a requested change is not flagged as a defect. */
  readonly candidateDirection?: CandidateDirection;
  /** The points of the earlier reviews and their answers, when those reviews gave a verdict. */
  readonly earlierReviews?: EarlierReviews;
  /** The reviewed application plan, the source of the job's central themes for the emphasis review. */
  readonly applicationPlan?: ApplicationPlan;
  readonly retrievedEvidence?: readonly ScoredEvidenceChunk[];
  /** What the run may still spend; the agent refuses a call whose worst cost would pass it. */
  readonly remainingCostUsd?: number;
  readonly signal?: AbortSignal;
}

export interface AuthorAgent {
  readonly execute: (request: AuthorRequest) => Promise<AgentExecution<DraftArtifact>>;
}

export interface CriticAgent {
  /** Its review weighs what a revision gave up, so a lost requirement is announced, not blocking. */
  readonly weighsLostCoverage?: boolean;
  readonly execute: (request: CriticRequest) => Promise<AgentExecution<Critique>>;
}

export interface ExecutionRecord<T = DraftArtifact | Critique> {
  readonly id: string;
  readonly runId: string;
  readonly contextSnapshotId: string;
  readonly round: number;
  readonly step: Exclude<OrchestrationStep, null>;
  readonly status: ExecutionStatus;
  readonly output?: T;
  readonly provider: string;
  /** The endpoint that served a completed call; absent on failures and on runs that predate it. */
  readonly route?: string;
  /** Present when the completed call fell back from its primary route. */
  readonly routeFallback?: RouteFallbackRecord;
  /** Present when a fallback critic served the call in place of the configured one (#3122). */
  readonly criticFallback?: CriticFallbackRecord;
  /** Present when Claude declined the call and the fallback model answered it (#3120). */
  readonly refusalFallback?: RefusalFallbackRecord;
  readonly modelId: string;
  readonly providerRequestId: string | null;
  readonly outputChecksum?: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
  /** Prompt-cache reads and writes of a completed call (#1986); absent on runs that predate them. */
  readonly cachedInputTokens?: number;
  readonly cacheWriteInputTokens?: number;
  readonly estimatedUsd: number | null;
  readonly completedAt: string;
  /** The retrieved chunks the call was sent, by source and line range; absent without retrieval. */
  readonly retrievedEvidence?: readonly RetrievedEvidenceRef[];
  readonly errorCode?: string;
  readonly attempt?: number;
  readonly maxAttempts?: number;
  readonly retryable?: boolean;
  /** On a failed execution, which call failed; absent on runs that predate it. */
  readonly failedCall?: FailedProviderCall;
  readonly adjudicatedRevisionTrace?: AdjudicatedRevisionTrace;
  /** Judged requirement coverage; present only on a critic execution that was sent requests. */
  readonly coverageJudgement?: ExecutionCoverageJudgement;
  /** Resolved, persisting and new findings; present only on the critic pass after an attributed revision. */
  readonly findingClassification?: RevisionFindingClassification;
  /** How an author revision was produced; absent on a first draft and on runs that predate patches. */
  readonly revisionMode?: AuthorRevisionMode;
  /** Sizes of a completed full author proposal (#3418); absent on patches and older runs. */
  readonly draftSizes?: AuthorDraftSizes;
  /** The findings the step raised on its own output, so a resumed run keeps them (#4005). */
  readonly outputFindings?: readonly ValidationIssue[];
  /** What a revision answered to the points it was given (#4254). */
  readonly pointReplies?: readonly PointReply[];
  /**
   * Issue counts of a failed call's rejected response, with the rejected proposal's
   * `proposed_sections` and `proposed_blocks` (#3418); absent on other failures and older runs.
   */
  readonly diagnosticCounts?: readonly RunErrorDiagnosticCount[];
}

/** Content-free sizes of one full author proposal and of the draft built from it (#3418). */
export interface AuthorDraftSizes {
  readonly proposedSections: number;
  readonly proposedBlocks: number;
  readonly keptSections: number;
  readonly keptBlocks: number;
  readonly removedBlocks: number;
  readonly shortenedBlocks: number;
  /** Required sections the proposal left out although the evidence supports them. */
  readonly omittedRequiredSections: number;
  /** Whether the call revised a remembered rejected proposal instead of starting over. */
  readonly revisedRejectedProposal: boolean;
}

/**
 * `patch`: targeted edits to the current draft (#1112). `full`: a whole new proposal.
 * `patch-fallback`: a targeted patch was tried and could not be used, so a full proposal was requested.
 */
export type AuthorRevisionMode = "patch" | "full" | "patch-fallback";

/** Coverage assessments after the critic's verdicts, stored with that critic execution. */
export interface ExecutionCoverageJudgement {
  readonly instructionsVersion: string | null;
  readonly assessments: readonly RequirementCoverageAssessment[];
  /** Content-free counts only. */
  readonly summary: CoverageJudgementSummary;
}

/** The requirement assessments for a draft and the subset the critic is asked to judge. */
export interface CoverageJudgementPlan {
  readonly assessments: readonly RequirementCoverageAssessment[];
  readonly requests: readonly CoverageJudgementRequest[];
}

/**
 * Optional port that proposes coverage judgements for the critic step. Returning `undefined` or
 * throwing leaves the critic request, and the run, exactly as they are without a planner.
 */
export interface CoverageJudgementPlanner {
  readonly plan: (input: {
    readonly artifact: DraftArtifact;
    readonly context: ContextSnapshot;
    readonly signal?: AbortSignal;
  }) => Promise<CoverageJudgementPlan | undefined>;
}

export const runFailureStages = [
  "transport-parsing",
  "response-schema-validation",
  "artifact-schema-validation",
  "factual-invariant-rejection",
  "output-token-budget-exceeded",
] as const;

export type RunFailureStage = (typeof runFailureStages)[number];

export interface RunError {
  readonly code: string;
  readonly message: string;
  readonly provider: string;
  readonly modelId: string;
  readonly step: Exclude<OrchestrationStep, null>;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly retryable: boolean;
  /** Absolute, content-free time before which a retry must not be attempted. */
  readonly retryNotBefore?: string;
  /**
   * When a subscription usage limit resets, as an ISO timestamp. Present only on a
   * `usage-limit` error whose provider reported a validated time.
   */
  readonly usageLimitResetsAt?: string;
  readonly providerRequestId: string | null;
  readonly failureStage?: RunFailureStage;
  readonly failureReason?: RunFailureStage;
  readonly diagnostics?: readonly RunErrorDiagnostic[];
  /**
   * Exact, content-free issue counts per diagnostic code across the whole
   * rejection. Unlike `diagnostics`, this is not capped at eight issues.
   */
  readonly diagnosticCounts?: readonly RunErrorDiagnosticCount[];
  /** The provider call a step's execution failed on; absent on other failures and older runs. */
  readonly failedCall?: FailedProviderCall;
}

export interface RunErrorDiagnostic {
  readonly code: string;
  readonly path: string;
}

/** Number of issues with one diagnostic code; the code is a value, never a key. */
export interface RunErrorDiagnosticCount {
  readonly code: string;
  readonly count: number;
}

/** Content-free feedback from a prior retryable author or revision failure. */
export interface AuthorRetryFeedback {
  readonly failureCode: string;
  readonly failureStage?: RunFailureStage;
  readonly diagnostics?: readonly RunErrorDiagnostic[];
  readonly corrections?: readonly AuthorRetryCorrection[];
}

export interface RunSnapshot {
  readonly schemaVersion: 1;
  readonly runId: string;
  readonly workspaceId: string;
  readonly contextSnapshotId: string;
  readonly state: RunState;
  readonly round: number;
  readonly currentStep: OrchestrationStep;
  readonly budget: RunBudget;
  readonly artifact: DraftArtifact | null;
  readonly findings: readonly ValidationIssue[];
  readonly latestEvaluation: ReadinessEvaluation | null;
  readonly scoreHistory: readonly ReadinessScoreVector[];
  readonly executionHistory: readonly ExecutionRecord[];
  readonly totalCostUsd: number;
  readonly approval: ApprovalStatus;
  readonly startedAt: string;
  readonly updatedAt: string;
  readonly lastError: RunError | null;
  /** Active provider/orchestration milliseconds; absent on pre-duration snapshots. */
  readonly durationAccounting?: DurationAccounting | null;
  /** Optional for snapshots written before the adjudication runtime existed. */
  readonly adjudicationRuntime?: AdjudicationRuntimeState | null;
  /** Optional for snapshots written before approval readiness was persisted. */
  readonly readinessDecision?: ApplicationReadinessStoppingDecision | null;
  /**
   * Why autopilot paused the run at this arrival at approval: a conflict only the person can
   * settle (a disputed claim or a blocking factuality finding). Null when the run arrived for
   * another reason; absent on snapshots written before it was kept (#2013).
   */
  readonly autopilotPause?: "conflict" | null;
  /** Exact content binding for the artifact approved by the human. */
  readonly approvedArtifact?: ApprovedArtifactBinding | null;
  /** The candidate's direction for the round in `candidateDirection.round`; absent without one. */
  readonly candidateDirection?: CandidateDirection | null;
  /** The plan step before the first draft; absent on runs that do not plan. */
  readonly applicationPlan?: ApplicationPlanState | null;
  /**
   * The newest version a critique finished on, kept so the run can go back to it (#3684) when a
   * newer version cannot be checked. Absent on snapshots written before it was kept.
   */
  readonly checkedVersion?: CheckedVersion | null;
  /** An earlier checked version with fewer blocking findings, while the review goes on (#4007). */
  readonly bestVersion?: CheckedVersion | null;
  /** The later checked version the review set aside when it ended on an earlier, better one. */
  readonly passedOver?: PassedOverVersion | null;
  /** The first round versions compare from: the candidate's last requested revision. */
  readonly comparesFromRound?: number;
  /**
   * When the person chose to leave this ended run as it is (#3687), so every screen shows it set
   * aside; null or absent when they did not, or took it back.
   */
  readonly setAsideAt?: string | null;
  /**
   * The extra cost and time the run got when its limit hit before its first draft (#4139), already
   * counted in `budget`; null or absent when it got none.
   */
  readonly draftContinuation?: DraftContinuation | null;
  /** The rounds added past the run's own limit (#3649), already counted in `budget`. */
  readonly extraRounds?: readonly ExtraRound[];
}

/** A version the critic checked, with what its critique left for the person. */
export interface CheckedVersion {
  readonly round: number;
  readonly artifact: DraftArtifact;
  readonly findings: readonly ValidationIssue[];
  readonly latestEvaluation: ReadinessEvaluation | null;
  readonly scoreHistory: readonly ReadinessScoreVector[];
}

export type RunEventType =
  | "run.created"
  | "state.changed"
  | "step.started"
  | "step.completed"
  | "execution.reused"
  | "coverage.judged"
  | "provider.failed"
  | "provider.recovered"
  | "provider.usage-limit"
  | "budget.exhausted"
  | "budget.extended"
  | "user.paused"
  | "user.stopped"
  | "user.approved"
  | "user.exported"
  | "user.revision-requested"
  | "user.adjudicated-revision-requested"
  | "user.round-budget-recovered"
  | "user.returned-to-checked-version"
  | "user.set-aside";

export interface RunEventInput {
  readonly id: string;
  readonly runId: string;
  readonly workspaceId: string;
  readonly type: RunEventType;
  readonly state: RunState;
  readonly round: number;
  readonly step: OrchestrationStep;
  readonly createdAt: string;
  readonly details?: Readonly<Record<string, string | number | boolean | null>>;
}

export interface RunEvent extends RunEventInput {
  readonly sequence: number;
}

export interface RunStore {
  readonly loadRun: (runId: string) => Promise<RunSnapshot | undefined>;
  readonly saveRun: (snapshot: RunSnapshot) => Promise<void>;
  readonly saveExecution: (execution: ExecutionRecord) => Promise<void>;
  readonly findCompletedExecution: (
    runId: string,
    round: number,
    step: Exclude<OrchestrationStep, null>,
  ) => Promise<ExecutionRecord | undefined>;
  readonly appendEvent: (event: RunEventInput) => Promise<RunEvent>;
  readonly listEvents: (runId: string) => Promise<readonly RunEvent[]>;
  /** The candidate's recorded finding decisions for the run, oldest first; absent when not kept. */
  readonly listFindingDecisions?: (runId: string) => Promise<readonly FindingDecisionEntry[]>;
}

export interface OrchestrationRequest {
  readonly runId: string;
  readonly workspace: Workspace;
  readonly context: ContextSnapshot;
  readonly budget: RunBudget;
  readonly initialArtifact?: DraftArtifact;
  /** Kept as an optional compatibility field for the original scaffold. */
  readonly input?: WorkspaceInput;
}

export interface ResumeOptions {
  readonly context?: ContextSnapshot;
  readonly budget?: RunBudget;
  readonly signal?: AbortSignal;
  /** Lets the run go on once past its limit to reach a first draft (#4139); absent never does. */
  readonly draftContinuation?: DraftContinuationOffer;
}

export interface RequestRevisionOptions {
  /**
   * The candidate's short direction for the author of the next round. It is sent to the revising
   * author and to the critic of that round, and is never treated as evidence.
   */
  readonly candidateDirection?: string;
  /**
   * Adds one round past the run's limits (#3649), under the reservation that pays for it. Refused
   * while the run still has room for a revision of its own.
   */
  readonly extraRound?: { readonly reservationId: string };
}

export interface ApproveOptions {
  /**
   * The person's reason for approving even though final CV checks fail. It is
   * ignored when the checks pass and required to approve when they fail.
   */
  readonly readinessOverrideRationale?: string;
  /**
   * The candidate's review edits, latest per block. When any changes a block's text, approval
   * binds a new version carrying them and re-runs the final checks on it (#1899).
   */
  readonly candidateEdits?: readonly CandidateBlockEdit[];
  /**
   * The lines the candidate added in the review. Approval binds a new version carrying them and
   * runs the final checks on it, as for edits.
   */
  readonly candidateAdditions?: readonly CandidateBlockAddition[];
}

export interface OrchestrationEngine {
  /** Persist a new run without invoking an author or critic. */
  readonly begin: (request: OrchestrationRequest) => Promise<RunSnapshot>;
  readonly start: (request: OrchestrationRequest) => Promise<RunSnapshot>;
  readonly resume: (runId: string, options?: ResumeOptions) => Promise<RunSnapshot>;
  readonly pause: (runId: string) => Promise<RunSnapshot>;
  /**
   * Lift the person's pause without executing: the run returns to the state of its current step,
   * so a background worker can resume it. `resume` lifts a pause and executes in one call.
   */
  readonly releasePause: (runId: string) => Promise<RunSnapshot>;
  readonly stop: (runId: string) => Promise<RunSnapshot>;
  readonly recoverToReview: (runId: string) => Promise<RunSnapshot>;
  readonly recoverRoundBudget: (runId: string) => Promise<RunSnapshot>;
  /**
   * Make the newest checked version the run's draft again, when the current one has no finished
   * critique (#3684), or reopen a stopped run on it (#3685): the run waits for approval on it and
   * nothing runs or is spent. The stop itself stays a stop, so a step in flight still yields to it.
   */
  readonly returnToCheckedVersion: (runId: string) => Promise<RunSnapshot>;
  /**
   * Mark an ended run as left as it is, or take the mark back (#3687). Nothing runs; the mark
   * only changes what the screens offer first.
   */
  readonly setAside: (runId: string, aside: boolean) => Promise<RunSnapshot>;
  readonly approve: (runId: string, options?: ApproveOptions) => Promise<RunSnapshot>;
  readonly markExported: (runId: string) => Promise<RunSnapshot>;
  readonly requestRevision: (
    runId: string,
    options?: RequestRevisionOptions,
  ) => Promise<RunSnapshot>;
  readonly requestAdjudicatedRevision: (
    runId: string,
    input: RequestAdjudicatedRevisionInput,
  ) => Promise<RunSnapshot>;
  readonly events: (runId: string) => Promise<readonly RunEvent[]>;
}

export interface OrchestrationEngineOptions {
  readonly author: AuthorAgent;
  readonly critic: CriticAgent;
  readonly store: RunStore;
  readonly now?: () => string;
  readonly contextResolver?: (contextSnapshotId: string) => Promise<ContextSnapshot | undefined>;
  readonly retrieval?: RetrievalPort;
  /**
   * Keep revising through blocking findings and stalled scores until the round
   * limit, pausing for the candidate only on readiness or a conflict (a disputed
   * claim or a blocking factuality finding). Off by default.
   */
  readonly autopilot?: boolean;
  /** Asks the critic to judge semantic coverage candidates; absent keeps the critic step as is. */
  readonly coverageJudgement?: CoverageJudgementPlanner;
  /** Plans the application before the first draft; absent keeps the run as it is without a plan. */
  readonly planner?: ApplicationPlanner;
  /** Receives content-free spans per run, attempt and retrieval (#1102); records nothing when absent. */
  readonly tracer?: RunTracer;
}

export interface StorageRunStore extends RunStore {}

interface AuditStorage extends StoragePort {
  readonly appendAuditEvent: (input: AuditEventInput) => Promise<unknown>;
  readonly listAuditEvents: (workspaceId: string) => Promise<readonly AuditRecord[]>;
  readonly auditEvents?: NonNullable<RunEventAuditStorage<AuditRecord>["auditEvents"]>;
  readonly saveRunSnapshot?: (input: RunSnapshotRecordInput) => Promise<unknown>;
  readonly listDecisions?: (runId: string) => Promise<readonly { readonly payload: JsonValue }[]>;
  readonly getLatestRunSnapshot?: (runId: string) => Promise<
    | {
        readonly payload: JsonValue;
      }
    | undefined
  >;
}

interface AuditRecord {
  readonly eventType: string;
  readonly entityId: string;
  readonly payload: JsonValue;
}

const terminalStates: ReadonlySet<RunState> = new Set(["approved", "exported", "stopped"]);
export const MAX_ORCHESTRATION_ATTEMPTS = 3;
const stepStates: Readonly<Record<Exclude<OrchestrationStep, null>, RunState>> = {
  author: "drafting",
  critic: "reviewing",
  revision: "revising",
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function freeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) {
    return value;
  }
  Object.freeze(value);
  for (const child of Object.values(value)) {
    freeze(child);
  }
  return value;
}

function immutable<T>(value: T): T {
  return freeze(clone(value));
}

function nonEmpty(value: string, field: string): string {
  if (value.trim() === "") {
    throw new Error(`${field} must not be empty.`);
  }
  return value;
}

function positiveInteger(value: number, field: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${field} must be a positive integer.`);
  }
  return value;
}

function validateBudget(budget: RunBudget): RunBudget {
  const maxRounds = positiveInteger(budget.maxRounds, "maxRounds");
  for (const [name, value] of [
    ["maxCostUsd", budget.maxCostUsd],
    ["maxDurationMs", budget.maxDurationMs],
  ] as const) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      throw new Error(`${name} must be a finite non-negative number.`);
    }
  }
  return immutable({
    maxRounds,
    ...(budget.maxCostUsd === undefined ? {} : { maxCostUsd: budget.maxCostUsd }),
    ...(budget.maxDurationMs === undefined ? {} : { maxDurationMs: budget.maxDurationMs }),
  });
}

function executionId(
  runId: string,
  round: number,
  step: Exclude<OrchestrationStep, null>,
  attempt: number,
): string {
  return `${runId}:${round}:${step}:attempt:${attempt}`;
}

function executionOutputIsArtifact(
  execution: ExecutionRecord,
): execution is ExecutionRecord<DraftArtifact> {
  return execution.step === "author" || execution.step === "revision";
}

function executionOutputIsCritique(
  execution: ExecutionRecord,
): execution is ExecutionRecord<Critique> {
  return execution.step === "critic";
}

function structurallyValidCritique(output: unknown): output is Critique {
  if (typeof output !== "object" || output === null || Array.isArray(output)) {
    return false;
  }
  const candidate = output as {
    readonly findings?: unknown;
    readonly schemaVersion?: unknown;
    readonly artifact?: unknown;
  };
  return (
    Array.isArray(candidate.findings) &&
    candidate.schemaVersion === undefined &&
    candidate.artifact === undefined
  );
}

/** States a run may be set aside in: it ended, or waits on the person, before an approval. */
const setAsideStates: ReadonlySet<RunState> = new Set([
  "stopped",
  "budget-exhausted",
  "provider-error",
  "awaiting-approval",
]);

/** The checked version a snapshot holds right after its critique finished. */
function checkedVersionOf(snapshot: RunSnapshot): CheckedVersion | null {
  if (snapshot.artifact === null) return null;
  return {
    round: snapshot.round,
    artifact: snapshot.artifact,
    findings: snapshot.findings,
    latestEvaluation: snapshot.latestEvaluation,
    scoreHistory: snapshot.scoreHistory,
  };
}

/**
 * The newest checked version of a run, from its kept copy or, on runs written before it was kept,
 * from the history: the draft written in the newest round whose critique finished, and that
 * critique's findings.
 */
export function newestCheckedVersion(snapshot: RunSnapshot): CheckedVersion | null {
  if (snapshot.checkedVersion != null) return snapshot.checkedVersion;
  const own = snapshot.executionHistory.filter(
    (execution) =>
      execution.runId === snapshot.runId &&
      execution.contextSnapshotId === snapshot.contextSnapshotId &&
      execution.status === "completed",
  );
  const rounds = own
    .filter(
      (execution) => execution.step === "critic" && structurallyValidCritique(execution.output),
    )
    .map((execution) => execution.round)
    .sort((left, right) => right - left);
  for (const round of rounds) {
    const draft = own.findLast(
      (execution) =>
        execution.round === round && (execution.step === "author" || execution.step === "revision"),
    );
    const critique = own.findLast(
      (execution) => execution.round === round && execution.step === "critic",
    );
    const artifact = draft?.output as DraftArtifact | undefined;
    if (artifact === undefined || typeof artifact !== "object" || !("version" in artifact)) {
      continue;
    }
    const output = critique?.output as Critique;
    return {
      round,
      artifact,
      findings: [...validateCritique(output), ...output.findings],
      latestEvaluation: null,
      scoreHistory: snapshot.scoreHistory.slice(0, round),
    };
  }
  return null;
}

export function hasCompletedIndependentCritique(
  snapshot: Pick<RunSnapshot, "runId" | "contextSnapshotId" | "round" | "executionHistory">,
): boolean {
  return (
    Array.isArray(snapshot.executionHistory) &&
    snapshot.executionHistory.some(
      (execution) =>
        execution.runId === snapshot.runId &&
        execution.contextSnapshotId === snapshot.contextSnapshotId &&
        execution.round === snapshot.round &&
        execution.step === "critic" &&
        execution.status === "completed" &&
        structurallyValidCritique(execution.output),
    )
  );
}

const providerErrorCodes = new Set([
  "authentication",
  "permission",
  "rate-limit",
  "quota-exhausted",
  "usage-limit",
  "timeout",
  "cancelled",
  "transient",
  "invalid-request",
  "invalid-response",
  "policy",
  "unknown",
  "provider-error",
]);

const userRetryableProviderErrorCodes = new Set([
  "authentication",
  "rate-limit",
  "timeout",
  "transient",
  "invalid-response",
]);

function safeProviderRequestId(value: unknown): string | null {
  if (typeof value !== "string" || value.length < 1 || value.length > 128) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value)) return null;
  if (
    /(?:^sk[-_]|api[-_]?key|token|secret|password|credential|authorization|bearer)/iu.test(value)
  ) {
    return null;
  }
  return value;
}

const maxRetryAfterMs = 60_000;

const isoInstantPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u;

/** A usage-limit reset time, only when it is a strict UTC ISO instant; never free text. */
function safeUsageLimitResetsAt(value: unknown): string | undefined {
  if (typeof value !== "string" || !isoInstantPattern.test(value)) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

function safeRetryAfterMs(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  return Math.min(maxRetryAfterMs, Math.round(value));
}

function retryNotBefore(value: unknown, now: string): string | undefined {
  const delay = safeRetryAfterMs(value);
  const nowMs = Date.parse(now);
  if (delay === undefined || !Number.isFinite(nowMs) || delay === 0) return undefined;
  return new Date(nowMs + delay).toISOString();
}

const diagnosticCodePattern = /^[A-Za-z0-9_-]{1,64}$/u;
const maxDiagnosticCountCodes = 32;
// Stream volume counts are characters, so a response that fills a 65k-token cap
// reports well over 100,000; keep them so the cause stays visible.
const maxDiagnosticCount = 10_000_000;

function compareDiagnosticCounts(
  left: RunErrorDiagnosticCount,
  right: RunErrorDiagnosticCount,
): number {
  if (left.count !== right.count) return right.count - left.count;
  return left.code < right.code ? -1 : left.code > right.code ? 1 : 0;
}

/** Keep at most 32 entries, highest counts first, ties broken by code order. */
function boundedDiagnosticCounts(
  entries: readonly RunErrorDiagnosticCount[],
): readonly RunErrorDiagnosticCount[] | undefined {
  if (entries.length === 0) return undefined;
  return [...entries].sort(compareDiagnosticCounts).slice(0, maxDiagnosticCountCodes);
}

/** Count safe diagnostic codes, dropping unsafe ones instead of renaming them. */
function countDiagnosticCodes(
  codes: Iterable<string>,
): readonly RunErrorDiagnosticCount[] | undefined {
  const counts = new Map<string, number>();
  for (const code of codes) {
    if (!diagnosticCodePattern.test(code)) continue;
    counts.set(code, Math.min(maxDiagnosticCount, (counts.get(code) ?? 0) + 1));
  }
  return boundedDiagnosticCounts([...counts.entries()].map(([code, count]) => ({ code, count })));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

/**
 * Validate untrusted diagnostic counts entry by entry. Invalid entries are
 * dropped individually; a repeated code keeps its first valid entry.
 */
function safeDiagnosticCounts(value: unknown): readonly RunErrorDiagnosticCount[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const entries: RunErrorDiagnosticCount[] = [];
  for (const entry of value as readonly unknown[]) {
    if (!isPlainObject(entry)) continue;
    const keys = Object.keys(entry);
    if (keys.length !== 2 || !keys.includes("code") || !keys.includes("count")) continue;
    const { code, count } = entry;
    if (
      typeof code !== "string" ||
      !diagnosticCodePattern.test(code) ||
      typeof count !== "number" ||
      !Number.isSafeInteger(count) ||
      count < 1 ||
      count > maxDiagnosticCount ||
      seen.has(code)
    ) {
      continue;
    }
    seen.add(code);
    entries.push({ code, count });
  }
  return boundedDiagnosticCounts(entries);
}

/** Executions recorded for the snapshot's current round and step. */
function stepAttempts(snapshot: RunSnapshot): number {
  return snapshot.executionHistory.filter(
    (execution) =>
      execution.runId === snapshot.runId &&
      execution.round === snapshot.round &&
      execution.step === snapshot.currentStep,
  ).length;
}

function providerFailure(
  value: unknown,
  context: ContextSnapshot,
  step: Exclude<OrchestrationStep, null>,
  attempt: number,
  now: string,
): RunError {
  const candidate =
    typeof value === "object" && value !== null
      ? (value as {
          readonly code?: unknown;
          readonly retryable?: unknown;
          readonly retryAfterMs?: unknown;
          readonly usageLimitResetsAt?: unknown;
          readonly requestId?: unknown;
          readonly failureStage?: unknown;
          readonly failureReason?: unknown;
          readonly diagnostics?: unknown;
          readonly diagnosticCounts?: unknown;
          readonly metadata?: { readonly diagnosticCounts?: unknown } | null;
        })
      : {};
  const selection =
    step === "critic" ? context.modelConfiguration.critic : context.modelConfiguration.author;
  const candidateCode =
    typeof candidate.code === "string" && candidate.code.trim() !== ""
      ? candidate.code
      : "provider-error";
  const code = providerErrorCodes.has(candidateCode) ? candidateCode : "provider-error";
  const retryable =
    userRetryableProviderErrorCodes.has(code) && attempt < MAX_ORCHESTRATION_ATTEMPTS;
  // A provider may omit Retry-After. Keep a short durable cooldown for rate
  // limits so an immediate manual click cannot start another retry burst.
  const retryAt = retryNotBefore(
    candidate.retryAfterMs ?? (code === "rate-limit" ? 5_000 : undefined),
    now,
  );
  const usageLimitResetsAt =
    code === "usage-limit" ? safeUsageLimitResetsAt(candidate.usageLimitResetsAt) : undefined;
  const rawFailureStage =
    typeof candidate.failureStage === "string"
      ? candidate.failureStage
      : typeof candidate.failureReason === "string"
        ? candidate.failureReason
        : undefined;
  const failureStage =
    rawFailureStage !== undefined && runFailureStages.includes(rawFailureStage as RunFailureStage)
      ? (rawFailureStage as RunFailureStage)
      : undefined;
  const diagnostics = Array.isArray(candidate.diagnostics)
    ? candidate.diagnostics.slice(0, 8).flatMap((diagnostic): RunErrorDiagnostic[] => {
        if (typeof diagnostic !== "object" || diagnostic === null) return [];
        const value = diagnostic as { readonly code?: unknown; readonly path?: unknown };
        if (
          typeof value.code !== "string" ||
          !/^[A-Za-z0-9_-]{1,64}$/u.test(value.code) ||
          typeof value.path !== "string" ||
          !/^[A-Za-z0-9_.-]{0,160}$/u.test(value.path)
        ) {
          return [];
        }
        return [{ code: value.code, path: value.path }];
      })
    : [];
  const diagnosticCounts = safeDiagnosticCounts(
    candidate.diagnosticCounts ?? candidate.metadata?.diagnosticCounts,
  );
  return {
    code,
    message:
      code === "usage-limit"
        ? "The subscription usage limit was reached. The run is paused; resume it after the limit resets."
        : retryable
          ? "The provider request failed. You can retry safely."
          : "The provider request failed. Retry is not available.",
    provider: selection.company,
    modelId: selection.modelId,
    step,
    attempt,
    maxAttempts: MAX_ORCHESTRATION_ATTEMPTS,
    retryable,
    ...(retryAt === undefined ? {} : { retryNotBefore: retryAt }),
    ...(usageLimitResetsAt === undefined ? {} : { usageLimitResetsAt }),
    providerRequestId: safeProviderRequestId(candidate.requestId),
    ...(failureStage === undefined ? {} : { failureStage, failureReason: failureStage }),
    diagnostics,
    ...(diagnosticCounts === undefined ? {} : { diagnosticCounts }),
  };
}

function executionFailure(error: unknown, signal?: AbortSignal): unknown {
  if (signal?.aborted !== true) return error;
  const reason = signal.reason;
  const name =
    typeof reason === "object" && reason !== null && "name" in reason
      ? String(reason.name)
      : "AbortError";
  return { code: name === "TimeoutError" ? "timeout" : "cancelled", retryable: false };
}

function validateCritique(value: Critique): readonly ValidationIssue[] {
  if (!Array.isArray(value.findings)) {
    return [
      { code: "invalid-critique", severity: "error", message: "Critique findings are required." },
    ];
  }
  const seen = new Set<string>();
  const issues: ValidationIssue[] = [];
  value.findings.forEach((finding, index) => {
    if (typeof finding.id !== "string" || finding.id.trim() === "") {
      issues.push({
        code: "invalid-critique-finding",
        severity: "error",
        message: `Critique finding ${index + 1} has no stable id.`,
      });
    } else if (seen.has(finding.id)) {
      issues.push({
        code: "duplicate-critique-finding",
        severity: "error",
        message: "Critique finding ids must be unique.",
      });
    } else {
      seen.add(finding.id);
    }
    if (finding.severity !== "error" && finding.severity !== "warning") {
      issues.push({
        code: "invalid-critique-severity",
        severity: "error",
        message: "Critique finding severity is invalid.",
      });
    }
    if (typeof finding.message !== "string" || finding.message.trim() === "") {
      issues.push({
        code: "invalid-critique-message",
        severity: "error",
        message: "Critique finding message is required.",
      });
    }
  });
  return issues;
}

function readinessContext(context: ContextSnapshot, verdict: Critique["verdict"]) {
  return {
    requirements: [...context.requirements],
    ...(context.scoredRequirementIds === undefined
      ? {}
      : { scoredRequirementIds: [...context.scoredRequirementIds] }),
    outputConstraints: {
      ...context.outputConstraints,
      requiredSections: [...context.outputConstraints.requiredSections],
    },
    readinessRubric: rubricAfterVerdict(context.readinessRubric, verdict),
  };
}

function asJson(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue;
}

type PendingAdjudication = Pick<
  AdjudicationRuntimeState,
  "report" | "plan" | "acceptedEffectOverrides"
>;

function assertAdjudicatedRevisionInput(
  input: RequestAdjudicatedRevisionInput,
): asserts input is RequestAdjudicatedRevisionInput {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new TypeError("Adjudicated revision input must be an object.");
  }
  const allowedKeys = new Set(["report", "decisions", "acceptedEffectOverrides"]);
  for (const key of Object.keys(input as object)) {
    if (!allowedKeys.has(key)) {
      throw new TypeError(`Unknown adjudicated revision input field: ${key}`);
    }
  }
  if (!Array.isArray(input.decisions)) {
    throw new TypeError("Adjudicated revision decisions must be an array.");
  }
  if (
    input.acceptedEffectOverrides !== undefined &&
    !Array.isArray(input.acceptedEffectOverrides)
  ) {
    throw new TypeError("Accepted effect overrides must be an array.");
  }
}

function canonicalAcceptedEffectOverrides(
  plan: AuthorAdjudicationPlan,
  candidates: readonly AdjudicatedRevisionEffectOverride[] | undefined,
): readonly AdjudicatedRevisionEffectOverride[] {
  const byFindingId = new Map<string, AdjudicatedRevisionEffectOverride>();
  for (const [index, candidate] of (candidates ?? []).entries()) {
    const parsed = adjudicatedRevisionEffectOverrideSchema.safeParse(candidate);
    if (!parsed.success) {
      throw new Error(`Accepted effect override ${index + 1} is invalid.`);
    }
    if (byFindingId.has(parsed.data.findingId)) {
      throw new Error(`Accepted effect override ${parsed.data.findingId} is duplicated.`);
    }
    const decision = plan.decisions.find(
      (candidateDecision) => candidateDecision.findingId === parsed.data.findingId,
    );
    if (decision === undefined) {
      throw new Error(`Accepted effect override ${parsed.data.findingId} is unknown.`);
    }
    if (decision.disposition !== "accept") {
      throw new Error(
        `Accepted effect override ${parsed.data.findingId} requires an accepted decision.`,
      );
    }
    byFindingId.set(parsed.data.findingId, parsed.data);
  }
  return plan.decisions.flatMap((decision) => {
    const override = byFindingId.get(decision.findingId);
    return override === undefined ? [] : [override];
  });
}

function pendingAdjudicationFor(
  snapshot: RunSnapshot,
  context: ContextSnapshot,
): PendingAdjudication | undefined {
  const runtime = snapshot.adjudicationRuntime;
  if (
    runtime !== undefined &&
    runtime !== null &&
    runtime.pendingRevisionRound !== undefined &&
    runtime.pendingRevisionRound !== null &&
    (!Number.isInteger(runtime.pendingRevisionRound) || runtime.pendingRevisionRound < 1)
  ) {
    throw new InvalidAdjudicationRuntimeError();
  }
  if (
    snapshot.state !== "revising" ||
    snapshot.currentStep !== "revision" ||
    runtime === undefined ||
    runtime === null
  ) {
    return undefined;
  }
  const allowedKeys = new Set([
    "report",
    "plan",
    "acceptedEffectOverrides",
    "trace",
    "pendingRevisionRound",
  ]);
  if (Object.keys(runtime).some((key) => !allowedKeys.has(key))) {
    throw new InvalidAdjudicationRuntimeError();
  }
  if (runtime.trace !== null) {
    if (runtime.pendingRevisionRound === snapshot.round) {
      throw new InvalidAdjudicationRuntimeError();
    }
    if (!adjudicatedRevisionTraceSchema.safeParse(runtime.trace).success) {
      throw new InvalidAdjudicationRuntimeError();
    }
    return undefined;
  }
  if (runtime.pendingRevisionRound !== snapshot.round) return undefined;
  if (snapshot.artifact === null) {
    throw new InvalidAdjudicationRuntimeError();
  }

  const report = independentReadinessReportSchema.safeParse(runtime.report);
  const plan = authorAdjudicationPlanSchema.safeParse(runtime.plan);
  if (!report.success || !plan.success || !Array.isArray(runtime.acceptedEffectOverrides)) {
    throw new InvalidAdjudicationRuntimeError();
  }
  if (
    report.data.contextSnapshotId !== snapshot.contextSnapshotId ||
    report.data.artifact.id !== snapshot.artifact.id ||
    report.data.artifact.version !== snapshot.artifact.version ||
    plan.data.contextSnapshotId !== context.id ||
    plan.data.contextSnapshotId !== snapshot.contextSnapshotId ||
    plan.data.sourceArtifact.id !== snapshot.artifact.id ||
    plan.data.sourceArtifact.version !== snapshot.artifact.version ||
    plan.data.sourceReport.artifact.id !== report.data.artifact.id ||
    plan.data.sourceReport.artifact.version !== report.data.artifact.version
  ) {
    throw new InvalidAdjudicationRuntimeError();
  }
  const acceptedEffectOverrides = canonicalAcceptedEffectOverrides(
    plan.data,
    runtime.acceptedEffectOverrides,
  );
  if (JSON.stringify(acceptedEffectOverrides) !== JSON.stringify(runtime.acceptedEffectOverrides)) {
    throw new InvalidAdjudicationRuntimeError();
  }
  return {
    report: immutable(report.data),
    plan: immutable(plan.data),
    acceptedEffectOverrides: immutable(acceptedEffectOverrides),
  };
}

class InvalidAdjudicationRuntimeError extends Error {
  constructor() {
    super("The persisted adjudication runtime state is invalid.");
    this.name = "InvalidAdjudicationRuntimeError";
  }
}

class InvalidAdjudicatedRevisionResponseError extends Error {
  readonly diagnostics: readonly RunErrorDiagnostic[];
  readonly diagnosticCounts: readonly RunErrorDiagnosticCount[] | undefined;
  constructor(
    diagnostics: readonly RunErrorDiagnostic[] = [
      { code: "invalid_lineage", path: "revisedArtifact" },
    ],
    diagnosticCounts?: readonly RunErrorDiagnosticCount[],
  ) {
    super("The adjudicated revision response is invalid.");
    this.name = "InvalidAdjudicatedRevisionResponseError";
    this.diagnostics = diagnostics;
    this.diagnosticCounts = diagnosticCounts;
  }
}

function deriveAdjudicatedRevisionTrace(
  pending: PendingAdjudication,
  sourceArtifact: DraftArtifact,
  revisedArtifact: unknown,
  createdAt: string,
  /** False only when replaying a stored version 1 trace, which carries no attribution. */
  attribute = true,
  /**
   * `edits` are the targeted revision's applied edits. On replay the edits are gone, so a stored
   * edit-sourced `attribution` is kept as recorded.
   */
  exact: {
    readonly edits?: readonly AppliedRevisionEdit[] | undefined;
    readonly attribution?: AdjudicatedRevisionAttribution | undefined;
  } = {},
): AdjudicatedRevisionTrace {
  const parsedRevisedArtifact = draftArtifactSchema.safeParse(revisedArtifact);
  if (!parsedRevisedArtifact.success) {
    const diagnostics = parsedRevisedArtifact.error.issues.slice(0, 8).map((issue) => {
      const code = issue.code.slice(0, 64);
      const path = issue.path
        .slice(0, 12)
        .filter(
          (segment): segment is string | number =>
            typeof segment === "number" ||
            (typeof segment === "string" && /^[A-Za-z][A-Za-z0-9_-]*$/u.test(segment)),
        )
        .join(".");
      return { code, path: path.slice(0, 160) || "revisedArtifact" };
    });
    throw new InvalidAdjudicatedRevisionResponseError(
      diagnostics.length > 0
        ? diagnostics
        : [{ code: "invalid_artifact_schema", path: "revisedArtifact" }],
      countDiagnosticCodes(
        parsedRevisedArtifact.error.issues.map((issue) => issue.code.slice(0, 64)),
      ),
    );
  }
  try {
    return traceAdjudicatedRevision({
      plan: pending.plan,
      sourceArtifact,
      revisedArtifact: parsedRevisedArtifact.data,
      // A fresh stamp must not precede its plan or the author's revised artifact.
      // A valid stored trace already satisfies this, so replay is unchanged.
      createdAt: notBefore(createdAt, pending.plan.createdAt, parsedRevisedArtifact.data.createdAt),
      acceptedEffectOverrides: pending.acceptedEffectOverrides,
      ...(attribute
        ? {
            attribution:
              exact.attribution?.source === "edits"
                ? exact.attribution
                : attributeRevision({
                    plan: pending.plan,
                    sourceArtifact,
                    revisedArtifact: parsedRevisedArtifact.data,
                    ...(exact.edits === undefined ? {} : { edits: exact.edits }),
                  }),
          }
        : {}),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const code = message.includes("override")
      ? "unused_override"
      : message.includes("parent")
        ? "invalid_parent"
        : message.includes("version")
          ? "invalid_version"
          : message.includes("distinct")
            ? "identical_id"
            : "invalid_lineage";
    throw new InvalidAdjudicatedRevisionResponseError([{ code, path: "revisedArtifact" }]);
  }
}

export class InMemoryRunStore implements RunStore {
  private readonly runs = new Map<string, RunSnapshot>();
  private readonly executions = new Map<string, ExecutionRecord>();
  private readonly runEvents = new Map<string, RunEvent[]>();
  /** Finding decisions a test records for a run, oldest first. */
  public readonly findingDecisions = new Map<string, FindingDecisionEntry[]>();

  public async listFindingDecisions(runId: string): Promise<readonly FindingDecisionEntry[]> {
    return this.findingDecisions.get(runId) ?? [];
  }

  public async loadRun(runId: string): Promise<RunSnapshot | undefined> {
    const value = this.runs.get(runId);
    return value === undefined ? undefined : immutable(value);
  }

  public async saveRun(snapshot: RunSnapshot): Promise<void> {
    this.runs.set(snapshot.runId, immutable(snapshot));
  }

  public async saveExecution(execution: ExecutionRecord): Promise<void> {
    const existing = this.executions.get(execution.id);
    if (existing !== undefined && JSON.stringify(existing) !== JSON.stringify(execution)) {
      throw new Error(`Execution ${execution.id} is immutable.`);
    }
    this.executions.set(execution.id, immutable(execution));
  }

  public async findCompletedExecution(
    runId: string,
    round: number,
    step: Exclude<OrchestrationStep, null>,
  ): Promise<ExecutionRecord | undefined> {
    const candidates = [...this.executions.values()]
      .filter(
        (execution) =>
          execution.runId === runId &&
          execution.round === round &&
          execution.step === step &&
          execution.status === "completed",
      )
      .sort((left, right) => left.id.localeCompare(right.id));
    const value = candidates.at(-1);
    return value === undefined ? undefined : immutable(value);
  }

  public async appendEvent(input: RunEventInput): Promise<RunEvent> {
    const events = this.runEvents.get(input.runId) ?? [];
    const event = immutable({ ...input, sequence: events.length + 1 });
    events.push(event);
    this.runEvents.set(input.runId, events);
    return immutable(event);
  }

  public async listEvents(runId: string): Promise<readonly RunEvent[]> {
    return immutable(this.runEvents.get(runId) ?? []);
  }
}

export interface StorageRunStoreOptions {
  /** Store run-snapshot rows as references to executions and the draft; defaults to true. */
  readonly slimSnapshots?: boolean;
}

export function createStorageRunStore(
  storage: AuditStorage,
  options: StorageRunStoreOptions = {},
): StorageRunStore {
  const slimSnapshots = options.slimSnapshots ?? slimSnapshotWritesDefault;
  const referenceCache = createSnapshotReferenceCache();
  const runKey = (runId: string): string => `draft-loop:orchestration:run:${runId}`;
  const executionKey = executionStorageKey;
  const latestKey = (
    runId: string,
    round: number,
    step: Exclude<OrchestrationStep, null>,
  ): string => `draft-loop:orchestration:latest:${runId}:${round}:${step}`;

  const listEvents = async (runId: string): Promise<readonly RunEvent[]> => {
    const snapshotValue = await storage.get(runKey(runId));
    if (snapshotValue === undefined) return [];
    const workspaceId = parsedRunSnapshot(runId, snapshotValue, freeze).workspaceId;
    const events = await runEventAuditRecords(storage, workspaceId, runId);
    return immutable(
      events
        .map((event) => event.payload as unknown as RunEvent)
        .sort((left, right) => left.sequence - right.sequence),
    );
  };

  const store: StorageRunStore = {
    async loadRun(runId) {
      const value = await storage.get(runKey(runId));
      // A freshly parsed value shares nothing, so freezing it is enough; cloning a run snapshot
      // that carries its whole execution history would double the cost of every status read.
      if (value !== undefined) return parsedRunSnapshot(runId, value, freeze);
      const projected = await storage.getLatestRunSnapshot?.(runId);
      return projected === undefined
        ? undefined
        : immutable(await resolveSnapshotPayload(storage, projected.payload));
    },
    async saveRun(snapshot) {
      await storage.set(runKey(snapshot.runId), JSON.stringify(snapshot));
      if (storage.saveRunSnapshot === undefined) return;
      await storage.saveRunSnapshot({
        workspaceId: snapshot.workspaceId,
        runId: snapshot.runId,
        contextSnapshotId: snapshot.contextSnapshotId,
        state: snapshot.state,
        round: snapshot.round,
        currentStep: snapshot.currentStep,
        budget: asJson(snapshot.budget),
        artifactId: snapshot.artifact?.id ?? null,
        approval: snapshot.approval,
        totalCostUsd: snapshot.totalCostUsd,
        startedAt: snapshot.startedAt,
        updatedAt: snapshot.updatedAt,
        lastError: snapshot.lastError === null ? null : asJson(snapshot.lastError),
        payload: slimSnapshots
          ? await slimSnapshotPayload(storage, snapshot, referenceCache)
          : asJson(snapshot),
      });
    },
    async saveExecution(execution) {
      const key = executionKey(execution.runId, execution.id);
      const serialized = JSON.stringify(execution);
      const existing = await storage.get(key);
      if (existing !== undefined && existing !== serialized) {
        throw new Error(`Execution ${execution.id} is immutable.`);
      }
      await storage.set(key, serialized);
      if (execution.status === "completed") {
        await storage.set(
          latestKey(execution.runId, execution.round, execution.step),
          execution.id,
        );
      }
    },
    async findCompletedExecution(runId, round, step) {
      const id = await storage.get(latestKey(runId, round, step));
      if (id === undefined) return undefined;
      const value = await storage.get(executionKey(runId, id));
      return value === undefined ? undefined : immutable(JSON.parse(value) as ExecutionRecord);
    },
    async appendEvent(input) {
      const events = await listEvents(input.runId);
      const event = immutable({ ...input, sequence: events.length + 1 });
      await storage.appendAuditEvent({
        id: `orchestration-event:${input.runId}:${event.sequence}`,
        workspaceId: input.workspaceId,
        eventType: runEventAuditType,
        entityType: "run",
        entityId: input.runId,
        payload: asJson(event),
        createdAt: input.createdAt,
      });
      return event;
    },
    async listEvents(runId) {
      return listEvents(runId);
    },
    async listFindingDecisions(runId) {
      const records = (await storage.listDecisions?.(runId)) ?? [];
      return findingDecisionsFromPayloads(records.map(({ payload }) => payload));
    },
  };
  return store;
}

function initialSnapshot(request: OrchestrationRequest, now: string): RunSnapshot {
  const budget = validateBudget(request.budget);
  return immutable({
    schemaVersion: 1,
    runId: nonEmpty(request.runId, "runId"),
    workspaceId: request.workspace.id,
    contextSnapshotId: request.context.id,
    state: "drafting",
    round: 1,
    currentStep: "author",
    budget,
    artifact: request.initialArtifact ?? null,
    findings: [],
    latestEvaluation: null,
    scoreHistory: [],
    executionHistory: [],
    totalCostUsd: 0,
    approval: "pending",
    startedAt: now,
    updatedAt: now,
    lastError: null,
    durationAccounting: createDurationAccounting(now),
    adjudicationRuntime: null,
    readinessDecision: null,
    approvedArtifact: null,
  });
}

function validateOrchestrationRequest(request: OrchestrationRequest): void {
  if (request.context.workspaceId !== request.workspace.id) {
    throw new Error("The context snapshot must belong to the requested workspace.");
  }
  const validation = validateContextSnapshotInput(request.context);
  if (!validation.valid) {
    throw new SemanticValidationError(validation.issues);
  }
}

/** The plan only when it asks for judgements; a failing or absent planner changes nothing. */
async function requestedCoverage(
  planner: CoverageJudgementPlanner | undefined,
  input: Parameters<CoverageJudgementPlanner["plan"]>[0],
): Promise<CoverageJudgementPlan | undefined> {
  if (planner === undefined) return undefined;
  try {
    const plan = await planner.plan(input);
    return plan !== undefined && plan.requests.length > 0 ? plan : undefined;
  } catch {
    return undefined;
  }
}

/** A satisfied verdict may cite any block of the judged draft, not only the candidates. */
function judgedCoverage(
  plan: CoverageJudgementPlan,
  critique: Critique | undefined,
  artifact: DraftArtifact,
): ExecutionCoverageJudgement | undefined {
  try {
    const applied = applyCoverageJudgements(
      plan.assessments,
      plan.requests,
      critique?.coverageJudgements ?? [],
      artifact.sections.flatMap((section) => section.blocks.map(({ id }) => id)),
    );
    return {
      instructionsVersion: critique?.coverageJudgementInstructionsVersion ?? null,
      assessments: applied.assessments,
      summary: applied.summary,
    };
  } catch {
    // A malformed verdict payload must not fail a critic step that otherwise succeeded.
    return undefined;
  }
}

export function createOrchestrationEngine(
  options: OrchestrationEngineOptions,
): OrchestrationEngine & OrchestrationPort {
  const clock = options.now ?? (() => new Date().toISOString());
  const tracer = options.tracer ?? noopRunTracer;
  const contextsByRunId = new Map<string, ContextSnapshot>();
  const draftContinuations = new Map<string, DraftContinuationOffer>();

  /** What this engine last read or wrote for each run, so a stop made elsewhere is not overwritten. */
  const seenVersions = new Map<string, string>();
  const seen = (snapshot: RunSnapshot): RunSnapshot => {
    seenVersions.set(snapshot.runId, runVersion(snapshot));
    return snapshot;
  };

  const save = async (snapshot: RunSnapshot): Promise<RunSnapshot> => {
    const held = unseenPersonHold(
      await options.store.loadRun(snapshot.runId),
      seenVersions.get(snapshot.runId),
    );
    if (held !== undefined) throw new RunHeldByPersonError(held);
    const immutableSnapshot = immutable(snapshot);
    await options.store.saveRun(immutableSnapshot);
    return seen(immutableSnapshot);
  };

  const emit = async (
    snapshot: RunSnapshot,
    type: RunEventType,
    details?: RunEventInput["details"],
  ): Promise<RunEvent> => {
    const prior = await options.store.listEvents(snapshot.runId);
    return options.store.appendEvent({
      id: `${snapshot.runId}:event:${prior.length + 1}`,
      runId: snapshot.runId,
      workspaceId: snapshot.workspaceId,
      type,
      state: snapshot.state,
      round: snapshot.round,
      step: snapshot.currentStep,
      createdAt: snapshot.updatedAt,
      ...(details === undefined ? {} : { details }),
    });
  };

  const saveAndEmit = async (
    snapshot: RunSnapshot,
    type: RunEventType,
    details?: RunEventInput["details"],
  ): Promise<RunSnapshot> => {
    const saved = await save(snapshot);
    await emit(saved, type, details);
    return saved;
  };

  const activeStates: ReadonlySet<RunState> = new Set(["drafting", "reviewing", "revising"]);

  const settledForTransition = (snapshot: RunSnapshot, now: string): RunSnapshot => {
    try {
      return {
        ...snapshot,
        durationAccounting: settleDurationAccounting(
          snapshot.durationAccounting,
          snapshot.startedAt,
          now,
        ),
      };
    } catch {
      // A malformed persisted record must never be interpreted as zero active
      // time. The budget check fails closed; terminal/recovery transitions can
      // retain the malformed value without manufacturing a grant of time.
      return snapshot;
    }
  };

  /**
   * Settles a run a person stops or pauses. Nobody may have held it since its last save, and that
   * wait is not working time (#3746).
   */
  const settledForOutsideAction = (snapshot: RunSnapshot, now: string): RunSnapshot => {
    if (!activeStates.has(snapshot.state)) return settledForTransition(snapshot, now);
    try {
      return {
        ...snapshot,
        durationAccounting: settleDurationAccountingFromOutside(
          snapshot.durationAccounting,
          snapshot.startedAt,
          snapshot.updatedAt,
          now,
        ),
      };
    } catch {
      return snapshot;
    }
  };

  const activatedForTransition = (snapshot: RunSnapshot, now: string): RunSnapshot => {
    try {
      return {
        ...snapshot,
        durationAccounting: activateDurationAccounting(
          snapshot.durationAccounting,
          snapshot.startedAt,
          now,
        ),
      };
    } catch {
      return snapshot;
    }
  };

  const budgetReason = (snapshot: RunSnapshot, now: string): string | undefined =>
    runBudgetReason(snapshot, now);

  /**
   * The final CV checks over the current round's artifact and critiques: what approval checks.
   * The run computes them on arriving at approval too, so the screens show every blocker before
   * the person's first click.
   */
  const currentReadinessDecision = (
    snapshot: RunSnapshot,
    artifact: NonNullable<RunSnapshot["artifact"]>,
    context: ContextSnapshot,
    now: string,
    decisions: readonly FindingDecisionEntry[] = [],
  ) => {
    const currentCritiques = snapshot.executionHistory.filter(
      (execution) =>
        execution.runId === snapshot.runId &&
        execution.contextSnapshotId === snapshot.contextSnapshotId &&
        execution.round === snapshot.round &&
        execution.step === "critic" &&
        execution.status === "completed" &&
        structurallyValidCritique(execution.output),
    );
    const currentCritiqueFindings = currentCritiques.flatMap((execution) =>
      executionOutputIsCritique(execution) && execution.output !== undefined
        ? execution.output.findings
        : [],
    );
    // The artifact only changes when the round advances, so the latest critic
    // execution of the current round reviewed exactly this artifact, or the parent
    // of the version the candidate's review edits make at approval (#1899).
    const latestCritique = currentCritiques.at(-1);
    const coverageAssessments = latestCritique?.coverageJudgement?.assessments;
    const verdict =
      latestCritique !== undefined && executionOutputIsCritique(latestCritique)
        ? latestCritique.output?.verdict
        : undefined;
    const latestRevisionTrace = snapshot.adjudicationRuntime?.trace ?? undefined;
    return buildApplicationReadinessStoppingDecision({
      artifact,
      context,
      critiqueFindings: currentCritiqueFindings,
      ...(coverageAssessments === undefined ? {} : { coverageAssessments }),
      ...(verdict === undefined ? {} : { verdict }),
      round: roundsUsed(snapshot),
      budget: snapshot.budget,
      priorScoreHistory: snapshot.scoreHistory,
      ...(latestRevisionTrace === undefined ? {} : { latestRevisionTrace }),
      isSettledFinding: settledFindingCheck(artifact, snapshot.latestEvaluation, decisions),
      createdAt: now,
    });
  };

  /** The readiness decision a run arriving at approval shows; null when it cannot be computed. */
  const arrivalReadinessDecision = async (snapshot: RunSnapshot, now: string) => {
    if (snapshot.artifact === null || !hasCompletedIndependentCritique(snapshot)) return null;
    try {
      const context =
        contextsByRunId.get(snapshot.runId) ??
        (await options.contextResolver?.(snapshot.contextSnapshotId));
      if (context === undefined) return null;
      return currentReadinessDecision(
        snapshot,
        snapshot.artifact,
        context,
        notBefore(now, snapshot.artifact.createdAt, snapshot.adjudicationRuntime?.trace?.createdAt),
      );
    } catch {
      return null;
    }
  };

  const transitionToAwaitingApproval = async (
    snapshot: RunSnapshot,
    reason: string,
    now = clock(),
    details: RunEventInput["details"] = {},
  ): Promise<RunSnapshot> => {
    const settled = settledForTransition(snapshot, now);
    const updated = {
      ...settled,
      state: "awaiting-approval" as const,
      currentStep: null,
      approval: "pending" as const,
      readinessDecision: await arrivalReadinessDecision(settled, now),
      autopilotPause: reason === "autopilot-conflict" ? ("conflict" as const) : null,
      updatedAt: now,
      lastError: null,
    };
    await saveAndEmit(updated, "state.changed", { to: "awaiting-approval", reason, ...details });
    return updated;
  };

  const recordFailure = async (
    snapshot: RunSnapshot,
    failure: RunError,
    now = clock(),
  ): Promise<RunSnapshot> => {
    const settled = settledForTransition(snapshot, now);
    const updated = {
      ...settled,
      state: "provider-error" as const,
      updatedAt: now,
      lastError: failure,
    };
    await saveAndEmit(updated, "provider.failed", {
      code: failure.code,
      provider: failure.provider,
      modelId: failure.modelId,
      step: failure.step,
      attempt: failure.attempt,
      maxAttempts: failure.maxAttempts,
      retryable: failure.retryable,
      providerRequestId: failure.providerRequestId,
    });
    return updated;
  };

  /**
   * Pause, not fail, when a subscription usage limit interrupts a step. No failed execution is
   * recorded, so completed steps stay and the interrupted step runs again, with the same attempt
   * number, when the person resumes.
   */
  const pauseForUsageLimit = async (
    snapshot: RunSnapshot,
    failure: RunError,
    now: string,
  ): Promise<RunSnapshot> => {
    const updated = {
      ...settledForTransition(snapshot, now),
      state: "paused" as const,
      updatedAt: now,
      lastError: failure,
    };
    await saveAndEmit(updated, "provider.usage-limit", {
      provider: failure.provider,
      modelId: failure.modelId,
      step: failure.step,
      usageLimitResetsAt: failure.usageLimitResetsAt ?? null,
    });
    await emit(updated, "state.changed", { to: "paused", reason: "usage-limit" });
    return updated;
  };

  const exhaust = async (
    snapshot: RunSnapshot,
    reason: string,
    now: string,
  ): Promise<RunSnapshot> => {
    // Still in its step, so the run takes it up again from what is saved.
    const continued = await continuedBeforeDraft(
      snapshot,
      draftContinuations.get(snapshot.runId),
      now,
    );
    if (continued !== undefined) return saveAndEmit(continued, "budget.extended", { reason });
    const exhausted = {
      ...settledForTransition(snapshot, now),
      state: "budget-exhausted" as const,
      updatedAt: now,
      currentStep: null,
    };
    // Without a draft there is nothing to approve, so the run rests here (#4121).
    if (stoppedWithoutDraft(exhausted)) {
      return saveAndEmit(exhausted, "budget.exhausted", { reason });
    }
    // One save (#3639): a job that died between saving budget-exhausted and moving on left the run
    // there for good, where nothing can approve it. The event still records the budget stop.
    await emit(exhausted, "budget.exhausted", { reason });
    return transitionToAwaitingApproval(exhausted, reason, now);
  };

  /**
   * Whether the revision round has not started: nothing ran in it yet and the round before it was
   * checked, so the current draft is still that checked version.
   */
  const revisionNotStarted = (snapshot: RunSnapshot): boolean =>
    snapshot.artifact !== null &&
    !snapshot.executionHistory.some(
      (execution) => execution.runId === snapshot.runId && execution.round === snapshot.round,
    ) &&
    hasCompletedIndependentCritique({ ...snapshot, round: roundBefore(snapshot) });

  /**
   * Stops a run on its budget before a revision it could not get checked (#3683): the run goes to
   * approval on the version the critic last checked, instead of writing one no critique can check.
   */
  const keepCheckedVersion = async (
    snapshot: RunSnapshot,
    reason: string,
    now: string,
  ): Promise<RunSnapshot> => {
    const checked = {
      ...settledOnBestVersion(
        { ...snapshot, round: roundBefore(snapshot) },
        newestCheckedVersion(snapshot),
      ),
      currentStep: null,
      readinessDecision: null,
      approvedArtifact: null,
    };
    await emit(checked, "budget.exhausted", { reason, kept: "checked-version" });
    return transitionToAwaitingApproval(
      checked,
      "revision-unaffordable",
      now,
      keptVersionDetails(checked),
    );
  };

  /**
   * Finishes the move to approval for a run an earlier engine left in budget-exhausted (#3639).
   * The budget stop already happened, so nothing runs and nothing is spent. A run that stopped
   * before its first draft has nothing to approve and stays as it is (#4121).
   */
  const finishBudgetStop = async (snapshot: RunSnapshot): Promise<RunSnapshot> =>
    stoppedWithoutDraft(snapshot)
      ? snapshot
      : transitionToAwaitingApproval(snapshot, "budget-exhausted-recovered", clock());

  const executeStep = async (
    initialSnapshot: RunSnapshot,
    context: ContextSnapshot,
    signal?: AbortSignal,
    retryFeedback?: AuthorRetryFeedback,
    workflowSpan?: RunSpan,
  ): Promise<RunSnapshot> => {
    let snapshot = initialSnapshot;
    if (snapshot.currentStep === null) return snapshot;
    const step = snapshot.currentStep;
    const now = clock();
    const reason = budgetReason(snapshot, now);
    if (step === "revision") {
      const shortfall =
        reason ?? revisionBudgetReason(snapshot) ?? revisionTimeReason(snapshot, now);
      if (shortfall !== undefined && revisionNotStarted(snapshot)) {
        return keepCheckedVersion(snapshot, shortfall, now);
      }
    }
    if (reason !== undefined) return exhaust(snapshot, reason, now);

    // Persist a legacy migration or a paused/error-to-active transition before
    // invoking a provider so a restart cannot lose the active segment.
    if (activeStates.has(snapshot.state)) {
      const activated = activatedForTransition(snapshot, now);
      if (
        JSON.stringify(activated.durationAccounting) !== JSON.stringify(snapshot.durationAccounting)
      ) {
        snapshot = await save({ ...activated, updatedAt: now });
      }
    }

    let pendingAdjudication: PendingAdjudication | undefined;
    try {
      pendingAdjudication =
        step === "revision" ? pendingAdjudicationFor(snapshot, context) : undefined;
    } catch (error) {
      if (!(error instanceof InvalidAdjudicationRuntimeError)) throw error;
      const failureNow = clock();
      return recordFailure(
        snapshot,
        providerFailure(
          { code: "invalid-response", retryable: false },
          context,
          step,
          MAX_ORCHESTRATION_ATTEMPTS,
          failureNow,
        ),
        failureNow,
      );
    }

    const existing = await options.store.findCompletedExecution(
      snapshot.runId,
      snapshot.round,
      step,
    );
    if (existing !== undefined) {
      await emit(snapshot, "execution.reused", { executionId: existing.id, step });
      const alreadyRecorded = snapshot.executionHistory.some(({ id }) => id === existing.id);
      const replaySnapshot = alreadyRecorded
        ? snapshot
        : {
            ...snapshot,
            executionHistory: [...snapshot.executionHistory, existing],
            totalCostUsd: snapshot.totalCostUsd + (existing.estimatedUsd ?? 0),
            updatedAt: clock(),
          };
      let reusableSnapshot = replaySnapshot;
      if (pendingAdjudication !== undefined) {
        const runtime = snapshot.adjudicationRuntime;
        if (runtime === undefined || runtime === null || snapshot.artifact === null) {
          const failureNow = clock();
          return recordFailure(
            snapshot,
            providerFailure(
              { code: "invalid-response", retryable: false },
              context,
              step,
              MAX_ORCHESTRATION_ATTEMPTS,
              failureNow,
            ),
            failureNow,
          );
        }
        let trace: AdjudicatedRevisionTrace;
        try {
          const storedTrace =
            existing.adjudicatedRevisionTrace === undefined
              ? undefined
              : adjudicatedRevisionTraceSchema.safeParse(existing.adjudicatedRevisionTrace);
          if (storedTrace !== undefined && !storedTrace.success) {
            throw new InvalidAdjudicatedRevisionResponseError();
          }
          trace = deriveAdjudicatedRevisionTrace(
            pendingAdjudication,
            snapshot.artifact,
            existing.output,
            storedTrace?.success === true ? storedTrace.data.createdAt : clock(),
            storedTrace?.success !== true || storedTrace.data.schemaVersion === 2,
            {
              attribution: storedTrace?.success === true ? storedTrace.data.attribution : undefined,
            },
          );
          if (
            storedTrace?.success === true &&
            JSON.stringify(trace) !== JSON.stringify(storedTrace.data)
          ) {
            throw new InvalidAdjudicatedRevisionResponseError();
          }
        } catch {
          const failureNow = clock();
          return recordFailure(
            snapshot,
            providerFailure(
              { code: "invalid-response", retryable: false },
              context,
              step,
              MAX_ORCHESTRATION_ATTEMPTS,
              failureNow,
            ),
            failureNow,
          );
        }
        reusableSnapshot = {
          ...reusableSnapshot,
          adjudicationRuntime: {
            ...runtime,
            trace,
            pendingRevisionRound: null,
          },
        };
      }
      const saved = await save(reusableSnapshot);
      return completeStep(saved, context, existing, existing.outputFindings);
    }

    const attempt =
      snapshot.executionHistory.filter(
        (execution) =>
          execution.runId === snapshot.runId &&
          execution.round === snapshot.round &&
          execution.step === step,
      ).length + 1;
    if (attempt > MAX_ORCHESTRATION_ATTEMPTS) {
      return snapshot.state === "provider-error"
        ? snapshot
        : recordFailure(
            snapshot,
            providerFailure(
              { code: snapshot.lastError?.code, retryable: false },
              context,
              step,
              MAX_ORCHESTRATION_ATTEMPTS,
              clock(),
            ),
          );
    }
    const id = executionId(snapshot.runId, snapshot.round, step, attempt);
    await emit(snapshot, "step.started", { step, executionId: id });
    const agentSpan = tracer.startSpan(
      "invoke_agent",
      {
        "gen_ai.operation.name": "invoke_agent",
        "draftloop.run.id": snapshot.runId,
        "draftloop.round": snapshot.round,
        "draftloop.step": step,
        "draftloop.attempt": attempt,
      },
      workflowSpan,
    );
    let completedExecutionSaved = false;
    try {
      if (step === "critic" && snapshot.artifact === null) {
        throw new Error("critic requires an artifact");
      }
      const retrievalSpan =
        options.retrieval === undefined
          ? undefined
          : tracer.startSpan(
              "retrieve_evidence",
              { "draftloop.run.id": snapshot.runId },
              agentSpan,
            );
      const retrievedEvidence = options.retrieval
        ? await options.retrieval
            .queryEvidence(
              context.jobDescription || context.requirements.map((r) => r.text).join(" "),
              { workspaceId: snapshot.workspaceId },
            )
            .catch((error: unknown) => {
              if (context.candidateKnowledgeSelection !== undefined) {
                retrievalSpan?.end("error");
                throw error;
              }
              return [];
            })
        : undefined;
      retrievalSpan?.setAttributes({
        "draftloop.retrieved_chunks": retrievedEvidence?.length ?? 0,
        "draftloop.retrieved_sources": new Set(retrievedEvidence?.map((chunk) => chunk.sourceId))
          .size,
      });
      retrievalSpan?.end("ok");

      const planner = options.planner;
      if (planner?.applies(context) === true && needsApplicationPlan(snapshot)) {
        const planned = await advanceApplicationPlan({
          planner,
          snapshot,
          context,
          ...(retrievedEvidence ? { retrievedEvidence } : {}),
          ...(signal === undefined ? {} : { signal }),
          budgetReason: (current) => budgetReason(current, clock()),
          // Keep the local snapshot current, so a failure later in the step records the plan so far.
          persist: async (current, planStep) => {
            snapshot = await saveAndEmit({ ...current, updatedAt: clock() }, "step.completed", {
              step,
              planStep,
            });
            return snapshot;
          },
        });
        snapshot = planned.snapshot;
        const planReason = planned.exhausted ?? budgetReason(snapshot, clock());
        if (planReason !== undefined) {
          agentSpan.end("error");
          return exhaust(snapshot, planReason, clock());
        }
      }
      const applicationPlan =
        snapshot.applicationPlan === undefined || snapshot.applicationPlan === null
          ? undefined
          : guidingApplicationPlan(snapshot.applicationPlan);

      const coverageRequests =
        step === "critic"
          ? await requestedCoverage(options.coverageJudgement, {
              artifact: snapshot.artifact as DraftArtifact,
              context,
              ...(signal === undefined ? {} : { signal }),
            })
          : undefined;

      const requirementCoverage =
        step === "revision" ? revisionRequirementCoverage(withRoundBefore(snapshot)) : undefined;
      const candidateDirection = activeCandidateDirection(snapshot);
      const earlier = step === "critic" ? earlierReviews(snapshot) : undefined;
      const answer =
        step === "critic"
          ? withCarriedOmissionBlocking(
              await options.critic.execute({
                executionId: id,
                runId: snapshot.runId,
                round: snapshot.round,
                context,
                artifact: snapshot.artifact as DraftArtifact,
                deterministicFindings: snapshot.findings,
                ...(earlier === undefined ? {} : { earlierReviews: earlier }),
                ...(candidateDirection === undefined ? {} : { candidateDirection }),
                ...(applicationPlan === undefined ? {} : { applicationPlan }),
                ...(coverageRequests === undefined
                  ? {}
                  : { coverageJudgementRequests: coverageRequests.requests }),
                ...(retrievedEvidence ? { retrievedEvidence } : {}),
                ...remainingCostField(snapshot),
                ...(signal === undefined ? {} : { signal }),
              }),
              // After a run's first critique, an omission blocks only where it blocked before (#3758).
              newestCheckedVersion(snapshot)?.findings,
            )
          : await options.author.execute({
              executionId: id,
              runId: snapshot.runId,
              round: snapshot.round,
              context,
              currentArtifact: snapshot.artifact,
              findings: snapshot.findings,
              ...(candidateDirection === undefined ? {} : { candidateDirection }),
              ...(applicationPlan === undefined ? {} : { applicationPlan }),
              ...(pendingAdjudication === undefined ? {} : { pendingAdjudication }),
              ...(retryFeedback === undefined ? {} : { retryFeedback }),
              ...(requirementCoverage === undefined ? {} : { requirementCoverage }),
              ...(retrievedEvidence ? { retrievedEvidence } : {}),
              ...remainingCostField(snapshot),
              ...(signal === undefined ? {} : { signal }),
            });
      const execution =
        step === "critic"
          ? answer
          : { ...answer, output: numberedAfterPassedOver(answer.output, snapshot) };
      const adjudicatedRevisionTrace =
        pendingAdjudication === undefined
          ? undefined
          : deriveAdjudicatedRevisionTrace(
              pendingAdjudication,
              snapshot.artifact as DraftArtifact,
              execution.output,
              clock(),
              true,
              { edits: execution.appliedEdits },
            );
      const coverageJudgement =
        coverageRequests === undefined
          ? undefined
          : judgedCoverage(
              coverageRequests,
              execution.output as Critique | undefined,
              snapshot.artifact as DraftArtifact,
            );
      const priorTrace = snapshot.adjudicationRuntime?.trace;
      const findingClassification =
        step !== "critic" || priorTrace === null || priorTrace === undefined
          ? undefined
          : classifyRevisionFindings({
              trace: priorTrace,
              reviewedArtifact: snapshot.artifact as DraftArtifact,
              deterministicFindings: snapshot.findings,
              critiqueFindings: Array.isArray((execution.output as Critique).findings)
                ? (execution.output as Critique).findings
                : [],
              judgedRequirementIds:
                coverageJudgement === undefined
                  ? []
                  : judgedCoveredRequirementIds(coverageJudgement.assessments),
            });
      const record: ExecutionRecord = {
        id,
        runId: snapshot.runId,
        contextSnapshotId: context.id,
        round: snapshot.round,
        step,
        status: "completed",
        output: execution.output,
        provider: execution.provider,
        ...(execution.route === undefined ? {} : { route: execution.route }),
        ...(execution.routeFallback === undefined
          ? {}
          : { routeFallback: execution.routeFallback }),
        ...(execution.criticFallback === undefined
          ? {}
          : { criticFallback: execution.criticFallback }),
        ...(execution.refusalFallback === undefined
          ? {}
          : { refusalFallback: execution.refusalFallback }),
        modelId: execution.modelId,
        providerRequestId: execution.providerRequestId,
        outputChecksum: execution.outputChecksum,
        inputTokens: execution.inputTokens,
        outputTokens: execution.outputTokens,
        totalTokens: execution.totalTokens,
        ...cacheTokens(execution),
        estimatedUsd: execution.estimatedUsd,
        completedAt: execution.completedAt,
        ...retrievedEvidenceRefs(retrievedEvidence),
        attempt,
        maxAttempts: MAX_ORCHESTRATION_ATTEMPTS,
        retryable: false,
        ...(adjudicatedRevisionTrace === undefined ? {} : { adjudicatedRevisionTrace }),
        ...(coverageJudgement === undefined ? {} : { coverageJudgement }),
        ...(findingClassification === undefined ? {} : { findingClassification }),
        ...(execution.revisionMode === undefined ? {} : { revisionMode: execution.revisionMode }),
        ...(execution.draftSizes === undefined ? {} : { draftSizes: execution.draftSizes }),
        ...(execution.outputFindings === undefined
          ? {}
          : { outputFindings: execution.outputFindings }),
        ...(execution.pointReplies === undefined ? {} : { pointReplies: execution.pointReplies }),
      };
      await options.store.saveExecution(record);
      completedExecutionSaved = true;
      agentSpan.setAttributes(executionSpanAttributes(record));
      agentSpan.setAttributes(revisionSpanAttributes(execution));
      agentSpan.end("ok");
      const updated = {
        ...snapshot,
        executionHistory: [...snapshot.executionHistory, record],
        totalCostUsd: snapshot.totalCostUsd + (execution.estimatedUsd ?? 0),
        updatedAt: clock(),
        lastError: null,
        ...(adjudicatedRevisionTrace === undefined ||
        snapshot.adjudicationRuntime === undefined ||
        snapshot.adjudicationRuntime === null
          ? {}
          : {
              adjudicationRuntime: {
                ...snapshot.adjudicationRuntime,
                trace: adjudicatedRevisionTrace,
                pendingRevisionRound: null,
              },
            }),
      };
      const saved = await saveAndEmit(updated, "step.completed", { step, executionId: id });
      if (coverageJudgement !== undefined) {
        await emit(saved, "coverage.judged", {
          executionId: id,
          requested: coverageRequests?.requests.length ?? 0,
          instructionsVersion: coverageJudgement.instructionsVersion,
          ...coverageJudgement.summary,
        });
      }
      return completeStep(saved, context, record, execution.outputFindings);
    } catch (error) {
      // A completed execution is immutable. If snapshot/event persistence
      // fails after it was saved, let the caller retry/resume and reuse that
      // execution instead of attempting to overwrite it with a failed row.
      if (completedExecutionSaved) throw error;
      // A call refused before it started billed nothing: the run stops on its budget.
      const refusedForCost = callCostBudgetReason(error);
      if (refusedForCost !== undefined) {
        agentSpan.end("error");
        return exhaust(snapshot, refusedForCost, clock());
      }
      const failureNow = clock();
      // A failed plan review names the critic's model but stays a failure of this author step.
      const roleFailure = providerFailure(
        error instanceof InvalidAdjudicatedRevisionResponseError
          ? {
              code: "invalid-response",
              retryable: false,
              failureStage: "artifact-schema-validation",
              diagnostics: error.diagnostics,
              diagnosticCounts: error.diagnosticCounts,
            }
          : executionFailure(error, signal),
        context,
        planStepFailureRole(error) ?? step,
        attempt,
        failureNow,
      );
      const failedCall = failedProviderCall(error, roleFailure);
      const failure: RunError = { ...roleFailure, step, failedCall };
      if (failure.code === "usage-limit") {
        agentSpan.setAttributes({ "error.type": failure.code });
        agentSpan.end("error");
        return pauseForUsageLimit(snapshot, failure, failureNow);
      }
      // A rejected response was still billed; the run's cost and its cost limit count it.
      const billedCost = failedAttemptCost(error);
      const failedExecution: ExecutionRecord = {
        id,
        runId: snapshot.runId,
        contextSnapshotId: context.id,
        round: snapshot.round,
        step,
        status: "failed",
        provider: failure.provider,
        modelId: failure.modelId,
        providerRequestId: failure.providerRequestId,
        ...billedCost,
        // A billed call names its endpoint, so usage reports group it with completed calls.
        ...(billedCost.totalTokens === 0 || failedCall.route === undefined
          ? {}
          : { route: failedCall.route }),
        completedAt: clock(),
        errorCode: failure.code,
        attempt,
        maxAttempts: MAX_ORCHESTRATION_ATTEMPTS,
        retryable: failure.retryable,
        failedCall,
        ...(failure.diagnosticCounts === undefined || failure.diagnosticCounts.length === 0
          ? {}
          : { diagnosticCounts: failure.diagnosticCounts }),
      };
      await options.store.saveExecution(failedExecution);
      const failedPlanCall = planStepFailureCall(error);
      agentSpan.setAttributes({
        ...executionSpanAttributes(failedExecution),
        "error.type": failure.code,
        ...(failure.failureStage === undefined
          ? {}
          : { "draftloop.failure_stage": failure.failureStage }),
        // The first diagnostic code, such as max_tokens, says why an invalid response failed.
        ...(failure.diagnostics?.[0] === undefined
          ? {}
          : { "draftloop.failure_reason": failure.diagnostics[0].code }),
        // A failure of the plan step names its call, so it is counted apart from drafts (#3390).
        ...(failedPlanCall === undefined ? {} : { "draftloop.plan_call": failedPlanCall }),
      });
      agentSpan.end("error");
      return recordFailure(
        {
          ...snapshot,
          executionHistory: [...snapshot.executionHistory, failedExecution],
          totalCostUsd: snapshot.totalCostUsd + (billedCost.estimatedUsd ?? 0),
        },
        failure,
        failureNow,
      );
    }
  };

  const completeStep = async (
    snapshot: RunSnapshot,
    context: ContextSnapshot,
    execution: ExecutionRecord,
    outputFindings: readonly ValidationIssue[] = [],
  ): Promise<RunSnapshot> => {
    if (executionOutputIsArtifact(execution)) {
      const artifact = execution.output;
      if (artifact === undefined)
        return recordFailure(
          snapshot,
          providerFailure(
            { code: "invalid-response", retryable: false },
            context,
            execution.step,
            execution.attempt ?? 1,
            clock(),
          ),
        );
      const validation = validateDraftArtifact(artifact, {
        requirements: [...context.requirements],
        outputConstraints: {
          ...context.outputConstraints,
          requiredSections: [...context.outputConstraints.requiredSections],
        },
        ...(context.writingPolicy === undefined ? {} : { writingPolicy: context.writingPolicy }),
      });
      // The snapshot still holds the draft being revised; warn when a revision drops
      // every block the critic cited as covering a requirement.
      const previousCoverage =
        execution.step === "revision"
          ? revisionRequirementCoverage(withRoundBefore(snapshot))
          : undefined;
      const droppedCoverage =
        previousCoverage === undefined || snapshot.artifact === null
          ? []
          : droppedCoverageFindings({
              previousCoverage,
              previousArtifact: snapshot.artifact,
              revisedArtifact: artifact,
            });
      const now = clock();
      const updated = {
        ...snapshot,
        artifact,
        findings: [...validation.issues, ...outputFindings, ...droppedCoverage],
        state: "reviewing" as const,
        currentStep: "critic" as const,
        readinessDecision: null,
        approvedArtifact: null,
        updatedAt: now,
      };
      return saveAndEmit(updated, "state.changed", { to: "reviewing" });
    }
    if (
      !executionOutputIsCritique(execution) ||
      execution.output === undefined ||
      typeof execution.output !== "object" ||
      execution.output === null
    )
      return recordFailure(
        snapshot,
        providerFailure(
          { code: "invalid-response", retryable: false },
          context,
          execution.step,
          execution.attempt ?? 1,
          clock(),
        ),
      );
    const critiqueIssues = validateCritique(execution.output);
    const judgedIds =
      execution.coverageJudgement === undefined
        ? []
        : judgedCoveredRequirementIds(execution.coverageJudgement.assessments);
    // A requirement the previous critique found covered that this one does not is announced (#1861).
    const lostCoverage = lostCoverageFindings({
      previous: previousRoundCoverageAssessments(withRoundBefore(snapshot)),
      current: execution.coverageJudgement?.assessments,
      findings: snapshot.findings,
      blocks: options.critic.weighsLostCoverage !== true,
      previousArtifact: previousRoundDraft(withRoundBefore(snapshot)),
      currentArtifact: (snapshot.artifact as DraftArtifact | null) ?? undefined,
    });
    const combined = withoutJudgedUncoveredFindings(
      [...snapshot.findings, ...critiqueIssues, ...execution.output.findings, ...lostCoverage],
      judgedIds,
    );
    const decisions = (await options.store.listFindingDecisions?.(snapshot.runId)) ?? [];
    const evaluation = evaluateReadiness(
      snapshot.artifact as DraftArtifact,
      readinessContext(context, execution.output.verdict),
      {
        round: snapshot.round,
        priorScoreHistory: snapshot.scoreHistory,
        findings: combined,
        isSettledFinding: settledFindingCheck(
          snapshot.artifact as DraftArtifact,
          evaluationBefore(snapshot),
          decisions,
        ),
        maxRounds: snapshot.budget.maxRounds,
        ...(judgedIds.length === 0 ? {} : { coveredRequirementIds: judgedIds }),
      },
    );
    const now = clock();
    const consensus = assessConsensus(evaluation, {
      runId: snapshot.runId,
      artifact: snapshot.artifact as DraftArtifact,
      findings: combined,
      decisions,
      previousEvaluation: evaluationBefore(snapshot),
      classification: execution.findingClassification,
    });
    // The rounds stop as before; the findings the person reviews block on a token-match miss
    // only when the critic also reports the gap (#1789).
    const reviewFindings = withWordMatchGapsConfirmed(
      combined,
      criticReportedGapIds(
        execution.coverageJudgement?.assessments ?? [],
        execution.output.findings,
      ),
    );
    const agreement = reviewAgreement(
      execution.output.verdict,
      snapshot,
      reviewFindings,
      execution.output.findings,
    );
    // Advice costs nothing to take while a round is left, so the writer answers it once.
    const answersAdvice =
      options.autopilot === true &&
      agreement?.outcome !== "open" &&
      agreement?.adviceUnread === true &&
      snapshot.round < snapshot.budget.maxRounds;
    const agreed = agreement?.outcome === "agreed" && !answersAdvice;
    const settledEvaluation = agreed
      ? { ...consensus.evaluation, stopReason: "consensus-ready" as const }
      : consensus.evaluation;
    const critiqued = {
      ...snapshot,
      findings: reviewFindings,
      latestEvaluation: settledEvaluation,
      scoreHistory: [...snapshot.scoreHistory, evaluation.scoreVector],
      updatedAt: now,
    };
    const checkedVersion = checkedVersionOf(critiqued);
    const updated = {
      ...critiqued,
      checkedVersion,
      bestVersion: earlierBestVersion(snapshot, checkedVersion),
    };
    const ended = settledOnBestVersion(
      { ...updated, passedOver: null, state: "awaiting-approval", currentStep: null },
      checkedVersion,
    );
    if (
      !answersAdvice &&
      (evaluation.ready || (agreement !== undefined && agreement.outcome !== "open"))
    )
      return transitionToAwaitingApproval(
        ended,
        settledEvaluation.stopReason,
        now,
        keptVersionDetails(ended),
      );
    const autopilot = answersAdvice
      ? "continue"
      : options.autopilot === true && evaluation.shouldStop
        ? autopilotDecision({
            stopReason: evaluation.stopReason,
            round: snapshot.round,
            maxRounds: snapshot.budget.maxRounds,
            conflicts: autopilotConflicts(updated.artifact, combined),
            persistingFindings: consensus.persisting.length,
            ...(agreement === undefined ? {} : { agreement }),
          })
        : "stop";
    if (evaluation.shouldStop && autopilot !== "continue")
      return transitionToAwaitingApproval(
        ended,
        autopilot === "pause-on-conflict" &&
          hasAutopilotConflict(autopilotConflicts(ended.artifact, ended.findings))
          ? "autopilot-conflict"
          : settledEvaluation.stopReason,
        now,
        {
          ...(consensus.persisting.length === 0
            ? {}
            : { persistingFindings: consensus.persisting.join("; ") }),
          ...keptVersionDetails(ended),
        },
      );
    return saveAndEmit(
      {
        ...updated,
        state: "revising" as const,
        round: snapshot.round + 1,
        currentStep: "revision" as const,
      },
      "state.changed",
      autopilot === "continue" ? { to: "revising", reason: "autopilot" } : { to: "revising" },
    );
  };

  /**
   * Leave a retryable provider error for another attempt of the same step, or
   * return undefined when the attempt limit or a retry cooldown forbids it.
   */
  const resumeFailedStep = async (
    current: RunSnapshot,
  ): Promise<
    { readonly snapshot: RunSnapshot; readonly feedback?: AuthorRetryFeedback } | undefined
  > => {
    if (!canResumeFailedStep(current.lastError)) return undefined;
    let feedback: AuthorRetryFeedback | undefined;
    if (current.currentStep === "author" || current.currentStep === "revision") {
      const diagnostics = current.lastError.diagnostics;
      const corrections = buildAuthorRetryCorrections(diagnostics ?? []);
      feedback = {
        failureCode: current.lastError.code,
        ...(current.lastError.failureStage === undefined
          ? {}
          : { failureStage: current.lastError.failureStage }),
        ...(diagnostics === undefined
          ? {}
          : {
              diagnostics: diagnostics.slice(0, 8).map(({ code, path }) => ({ code, path })),
              ...(corrections.length === 0 ? {} : { corrections }),
            }),
      };
    }
    if (
      current.currentStep === null ||
      stepAttempts(current) >= MAX_ORCHESTRATION_ATTEMPTS ||
      current.lastError.attempt >= current.lastError.maxAttempts
    )
      return undefined;
    const retryNow = clock();
    if (
      current.lastError.retryNotBefore !== undefined &&
      Date.parse(current.lastError.retryNotBefore) > Date.parse(retryNow)
    ) {
      return undefined;
    }
    const activated = activatedForTransition(
      { ...current, state: stepStates[current.currentStep] },
      retryNow,
    );
    const resumed = await save({
      ...activated,
      state: stepStates[current.currentStep],
      lastError: null,
      updatedAt: retryNow,
    });
    await emit(resumed, "state.changed", { to: resumed.state, reason: "retry" });
    return { snapshot: resumed, ...(feedback === undefined ? {} : { feedback }) };
  };

  const advance = async (
    snapshot: RunSnapshot,
    context: ContextSnapshot,
    signal?: AbortSignal,
  ): Promise<RunSnapshot> => {
    let current = snapshot;
    let retryFeedback: AuthorRetryFeedback | undefined;
    if (current.state === "provider-error") {
      let retried: Awaited<ReturnType<typeof resumeFailedStep>>;
      try {
        retried = await resumeFailedStep(current);
      } catch (error) {
        if (error instanceof RunHeldByPersonError) return immutable(seen(error.held));
        throw error;
      }
      if (retried === undefined) return immutable(current);
      current = retried.snapshot;
      retryFeedback = retried.feedback;
    }
    const workflowSpan = tracer.startSpan("invoke_workflow", {
      "gen_ai.operation.name": "invoke_workflow",
      "draftloop.run.id": current.runId,
    });
    try {
      return await advanceSteps(current, context, retryFeedback, workflowSpan, signal);
    } catch (error) {
      // The person stopped or paused the run while a step ran: their action stands.
      if (error instanceof RunHeldByPersonError) {
        workflowSpan.end("ok");
        return immutable(seen(error.held));
      }
      workflowSpan.end("error");
      throw error;
    }
  };

  const advanceSteps = async (
    start: RunSnapshot,
    context: ContextSnapshot,
    firstRetryFeedback: AuthorRetryFeedback | undefined,
    workflowSpan: RunSpan,
    signal?: AbortSignal,
  ): Promise<RunSnapshot> => {
    let current = start;
    let retryFeedback = firstRetryFeedback;
    for (;;) {
      while (
        current.currentStep !== null &&
        !terminalStates.has(current.state) &&
        current.state !== "paused" &&
        current.state !== "awaiting-approval" &&
        current.state !== "provider-error"
      ) {
        const stepRetryFeedback =
          current.currentStep === "author" || current.currentStep === "revision"
            ? retryFeedback
            : undefined;
        try {
          current = await executeStep(current, context, signal, stepRetryFeedback, workflowSpan);
        } finally {
          retryFeedback = undefined;
        }
      }
      // A draft that outruns the output-token cap is usually shorter on the next
      // attempt, which is told to be more concise, so the first such failure of a
      // step retries without waiting for the user.
      if (
        current.state !== "provider-error" ||
        current.lastError?.failureStage !== "output-token-budget-exceeded" ||
        (current.currentStep !== "author" && current.currentStep !== "revision") ||
        stepAttempts(current) !== 1 ||
        signal?.aborted === true
      )
        break;
      const retried = await resumeFailedStep(current);
      if (retried === undefined) break;
      current = retried.snapshot;
      retryFeedback = retried.feedback;
    }
    workflowSpan.setAttributes({ "draftloop.round": current.round });
    workflowSpan.end(current.state === "provider-error" ? "error" : "ok");
    return immutable(current);
  };

  const loadForAction = async (runId: string): Promise<RunSnapshot> => {
    const snapshot = await options.store.loadRun(nonEmpty(runId, "runId"));
    if (snapshot === undefined) throw new Error(`Run ${runId} was not found.`);
    return seen(snapshot);
  };

  const begin = async (request: OrchestrationRequest): Promise<RunSnapshot> => {
    validateOrchestrationRequest(request);
    contextsByRunId.set(request.runId, request.context);
    const budget = validateBudget(request.budget);
    let snapshot = await options.store.loadRun(request.runId);
    if (snapshot !== undefined) seen(snapshot);
    if (snapshot === undefined) {
      snapshot = initialSnapshot({ ...request, budget }, clock());
      await saveAndEmit(snapshot, "run.created", { runId: snapshot.runId });
    }
    return immutable(snapshot);
  };

  const start = async (request: OrchestrationRequest): Promise<RunSnapshot> => {
    const snapshot = await begin(request);
    if (
      snapshot.state === "approved" ||
      snapshot.state === "stopped" ||
      snapshot.state === "exported"
    )
      return immutable(snapshot);
    const active =
      snapshot.state === "paused"
        ? { ...snapshot, state: stepStates[snapshot.currentStep ?? "author"], lastError: null }
        : snapshot;
    return advance(active, request.context);
  };

  const resume = async (runId: string, resumeOptions: ResumeOptions = {}): Promise<RunSnapshot> => {
    const snapshot = await loadForAction(runId);
    if (
      snapshot.state === "approved" ||
      snapshot.state === "stopped" ||
      snapshot.state === "exported"
    )
      return snapshot;
    if (snapshot.state === "budget-exhausted") return finishBudgetStop(snapshot);
    const legacyCriticRecovery =
      snapshot.state === "awaiting-approval" &&
      snapshot.artifact !== null &&
      !hasCompletedIndependentCritique(snapshot) &&
      snapshot.lastError?.step === "critic";
    if (snapshot.state === "awaiting-approval" && !legacyCriticRecovery) return snapshot;
    if (
      legacyCriticRecovery &&
      resumeOptions.context !== undefined &&
      (resumeOptions.context.id !== snapshot.contextSnapshotId ||
        resumeOptions.context.workspaceId !== snapshot.workspaceId)
    ) {
      throw new Error("The context snapshot does not match the run context.");
    }
    if (
      legacyCriticRecovery &&
      (snapshot.lastError?.retryable !== true ||
        snapshot.executionHistory.filter(
          (execution) =>
            execution.runId === snapshot.runId &&
            execution.round === snapshot.round &&
            execution.step === "critic",
        ).length >= MAX_ORCHESTRATION_ATTEMPTS ||
        snapshot.lastError.attempt >= snapshot.lastError.maxAttempts ||
        (snapshot.lastError.retryNotBefore !== undefined &&
          Date.parse(snapshot.lastError.retryNotBefore) > Date.parse(clock())))
    ) {
      return immutable(snapshot);
    }
    const context =
      resumeOptions.context ?? (await options.contextResolver?.(snapshot.contextSnapshotId));
    if (context === undefined)
      throw new Error("A context snapshot is required to resume this run.");
    contextsByRunId.set(runId, context);
    if (resumeOptions.draftContinuation === undefined) draftContinuations.delete(runId);
    else draftContinuations.set(runId, resumeOptions.draftContinuation);
    if (
      legacyCriticRecovery &&
      (context.id !== snapshot.contextSnapshotId || context.workspaceId !== snapshot.workspaceId)
    ) {
      throw new Error("The context snapshot does not match the run context.");
    }
    // Nobody held the run between its last save and this resume, so that wait is not working time.
    const retaken: RunSnapshot =
      activeStates.has(snapshot.state) && snapshot.durationAccounting
        ? {
            ...snapshot,
            durationAccounting: retakeDurationAccounting(
              snapshot.durationAccounting,
              snapshot.updatedAt,
              clock(),
            ),
          }
        : snapshot;
    const resumed =
      legacyCriticRecovery || resumeOptions.budget === undefined
        ? retaken
        : {
            ...retaken,
            budget: withRunExtras(validateBudget(resumeOptions.budget), retaken),
            updatedAt: clock(),
          };
    const active = legacyCriticRecovery
      ? { ...resumed, state: "provider-error" as const, currentStep: "critic" as const }
      : resumed.state === "paused"
        ? {
            ...resumed,
            state: stepStates[resumed.currentStep ?? "author"],
            lastError: null,
          }
        : resumed;
    return advance(active, context, resumeOptions.signal);
  };

  const pause = async (runId: string): Promise<RunSnapshot> => {
    const snapshot = await loadForAction(runId);
    if (
      terminalStates.has(snapshot.state) ||
      snapshot.state === "awaiting-approval" ||
      snapshot.state === "provider-error"
    )
      throw new RunTransitionError("Only an active run can be paused.");
    const now = clock();
    const updated = {
      ...settledForOutsideAction(snapshot, now),
      state: "paused" as const,
      updatedAt: now,
    };
    await saveAndEmit(updated, "user.paused");
    await emit(updated, "state.changed", { to: "paused" });
    return updated;
  };

  const releasePause = async (runId: string): Promise<RunSnapshot> => {
    const snapshot = await loadForAction(runId);
    // A half-done budget stop (#3639) is finished by the next resume, which has the run's context
    // to judge readiness, so the release leaves it as it is for the queued job.
    if (snapshot.state === "budget-exhausted") return snapshot;
    if (snapshot.state !== "paused")
      throw new RunTransitionError("Only a paused run can be resumed.");
    const now = clock();
    const updated = {
      ...activatedForTransition(snapshot, now),
      state: stepStates[snapshot.currentStep ?? "author"],
      lastError: null,
      updatedAt: now,
    };
    await save(updated);
    await emit(updated, "state.changed", { to: updated.state, reason: "pause-released" });
    return updated;
  };

  const stop = async (runId: string): Promise<RunSnapshot> => {
    const snapshot = await loadForAction(runId);
    if (snapshot.state === "stopped") return snapshot;
    if (terminalStates.has(snapshot.state))
      throw new RunTransitionError("The run is already terminal.");
    const now = clock();
    const updated = {
      ...settledForOutsideAction(snapshot, now),
      state: "stopped" as const,
      currentStep: null,
      updatedAt: now,
    };
    await saveAndEmit(updated, "user.stopped");
    await emit(updated, "state.changed", { to: "stopped" });
    return updated;
  };

  const recoverToReview = async (runId: string): Promise<RunSnapshot> => {
    const snapshot = await loadForAction(runId);
    if (snapshot.state !== "provider-error") {
      throw new RunTransitionError("Only a run with a provider error can return to review.");
    }
    if (!hasCompletedIndependentCritique(snapshot)) {
      throw new RunTransitionError(
        "A completed independent critic review is required before returning to review.",
      );
    }
    if (snapshot.artifact === null) {
      throw new RunTransitionError("A draft artifact is required to return to review.");
    }
    const now = clock();
    const updated = {
      ...settledForTransition(snapshot, now),
      state: "awaiting-approval" as const,
      currentStep: null,
      approval: "pending" as const,
      updatedAt: now,
    };
    await saveAndEmit(updated, "provider.recovered", {
      action: "return-to-review",
      code: snapshot.lastError?.code ?? "provider-error",
    });
    await emit(updated, "state.changed", { to: "awaiting-approval", reason: "provider-recovery" });
    return updated;
  };

  const approve = async (runId: string, approveOptions?: ApproveOptions): Promise<RunSnapshot> => {
    const overrideRationale =
      approveOptions?.readinessOverrideRationale === undefined
        ? undefined
        : readinessOverrideRationale(approveOptions.readinessOverrideRationale);
    const snapshot = await loadForAction(runId);
    if (snapshot.state !== "awaiting-approval")
      throw new RunTransitionError("Only a run awaiting approval can be approved.");
    if (!hasCompletedIndependentCritique(snapshot))
      throw new RunTransitionError(
        "A completed independent critic review is required before approval.",
      );
    const context =
      contextsByRunId.get(runId) ?? (await options.contextResolver?.(snapshot.contextSnapshotId));
    if (context === undefined)
      throw new Error("A context snapshot is required to approve this run.");
    contextsByRunId.set(runId, context);
    if (snapshot.artifact === null)
      throw new RunTransitionError("A draft artifact is required before approval.");
    // Approval may run in a later process whose wall clock reads earlier than
    // the drafted artifact; one causal stamp keeps every record ordered.
    const now = notBefore(
      clock(),
      snapshot.artifact.createdAt,
      snapshot.adjudicationRuntime?.trace?.createdAt,
    );
    const edits = applyCandidateEdits(
      snapshot.artifact,
      approveOptions?.candidateEdits ?? [],
      now,
      approveOptions?.candidateAdditions ?? [],
    );
    const edited = numberedAfterPassedOver(edits, snapshot);
    const approvedVersion = edited ?? snapshot.artifact;
    const readinessDecision = currentReadinessDecision(
      snapshot,
      approvedVersion,
      context,
      now,
      (await options.store.listFindingDecisions?.(runId)) ?? [],
    );
    if (edited !== null && !readinessDecision.applicationReady && overrideRationale === undefined)
      // The decision judges a version that exists only once approved, so nothing is saved.
      throw new RunTransitionError(
        `Your edited draft still fails the final CV checks (${[
          ...new Set(
            readinessDecision.blockers.map((blocker) =>
              blocker.code === "deterministic-error" ? blocker.checkCode : blocker.code,
            ),
          ),
        ].join(", ")}). Change the edits, or approve with an override reason.`,
        "edits_readiness_blocked",
      );
    const reviewed = {
      ...settledForTransition(snapshot, now),
      readinessDecision,
      approvedArtifact: null,
      updatedAt: now,
    };
    if (!readinessDecision.applicationReady && overrideRationale === undefined) {
      await save(reviewed);
      throw new RunTransitionError(
        `The current artifact is not application-ready (${readinessDecision.blockers
          .map((blocker) => blocker.code)
          .join(", ")}).`,
        "readiness_blocked",
      );
    }
    const updated = {
      ...reviewed,
      state: "approved" as const,
      approval: "approved" as const,
      currentStep: null,
      artifact: approvedVersion,
      approvedArtifact: {
        ...approvedArtifactBinding(approvedVersion),
        ...(readinessDecision.applicationReady || overrideRationale === undefined
          ? {}
          : {
              readinessOverride: {
                rationale: overrideRationale,
                blockers: readinessDecision.blockers.map((blocker) => blocker.code),
                createdAt: now,
              },
            }),
      },
      updatedAt: now,
    };
    await saveAndEmit(
      updated,
      "user.approved",
      readinessDecision.applicationReady ? undefined : { readinessOverride: true },
    );
    await emit(updated, "state.changed", { to: "approved" });
    return updated;
  };

  const markExported = async (runId: string): Promise<RunSnapshot> => {
    const snapshot = await loadForAction(runId);
    if (snapshot.state !== "approved" && snapshot.state !== "exported")
      throw new RunTransitionError("Only an approved run can be marked as exported.");
    if (!hasCompletedIndependentCritique(snapshot))
      throw new RunTransitionError(
        "A completed independent critic review is required before export.",
      );
    assertExactApprovedArtifact(
      snapshot.artifact,
      snapshot.approvedArtifact,
      snapshot.readinessDecision,
    );
    if (snapshot.state === "exported") return snapshot;
    if (snapshot.approval !== "approved")
      throw new RunTransitionError("Only an approved run can be marked as exported.");
    const now = clock();
    const updated = {
      ...settledForTransition(snapshot, now),
      state: "exported" as const,
      currentStep: null,
      updatedAt: now,
    };
    await saveAndEmit(updated, "user.exported");
    await emit(updated, "state.changed", { to: "exported" });
    return updated;
  };

  const requestAdjudicatedRevision = async (
    runId: string,
    input: RequestAdjudicatedRevisionInput,
  ): Promise<RunSnapshot> => {
    assertAdjudicatedRevisionInput(input);
    const snapshot = await loadForAction(runId);
    if (snapshot.state !== "awaiting-approval") {
      throw new Error("Only a run awaiting approval can request an adjudicated revision.");
    }
    if (!hasCompletedIndependentCritique(snapshot)) {
      throw new Error(
        "A completed independent critic review is required before requesting an adjudicated revision.",
      );
    }
    if (snapshot.artifact === null) {
      throw new Error("A draft artifact is required before requesting an adjudicated revision.");
    }
    const now = clock();
    const nextRound = roundsUsed(snapshot) + 1;
    if (roundsUsed(snapshot) >= snapshot.budget.maxRounds) {
      throw new Error(
        `Maximum round limit reached (${snapshot.budget.maxRounds}). Increase the workspace limit before requesting another revision.`,
      );
    }
    const exhaustedReason = budgetReason(snapshot, now);
    if (exhaustedReason !== undefined) {
      throw new Error(`Cannot request an adjudicated revision: ${exhaustedReason}.`);
    }
    const settled = settledForTransition(snapshot, now);

    let report: IndependentReadinessReport;
    try {
      report = independentReadinessReportSchema.parse(input.report);
    } catch {
      throw new Error("The independent readiness report is invalid.");
    }
    if (report.contextSnapshotId !== snapshot.contextSnapshotId) {
      throw new Error("The readiness report context does not match the run context.");
    }
    if (
      report.artifact.id !== snapshot.artifact.id ||
      report.artifact.version !== snapshot.artifact.version
    ) {
      throw new Error("The readiness report artifact does not match the current artifact.");
    }

    const decisions = input.decisions.map((decision, index) => {
      const parsed = authorAdjudicationDecisionInputSchema.safeParse(decision);
      if (!parsed.success) {
        throw new Error(`Adjudication decision ${index + 1} is invalid.`);
      }
      return parsed.data;
    });
    const plan = buildAuthorAdjudicationPlan({
      report,
      sourceArtifact: snapshot.artifact,
      // A report stamped just before a backward clock step is not future-dated.
      createdAt: notBeforeWithinClockStep(now, report.createdAt),
      decisions,
    });
    const acceptedEffectOverrides = canonicalAcceptedEffectOverrides(
      plan,
      input.acceptedEffectOverrides,
    );
    const runtime: AdjudicationRuntimeState = immutable({
      report,
      plan,
      acceptedEffectOverrides,
      trace: null,
      // The staged snapshot is still in the awaiting-approval round. Mark the
      // carrier as pending only in the following revision-round snapshot so a
      // crash between these durable writes cannot leak it into a legacy
      // requestRevision call.
      pendingRevisionRound: null,
    });
    const staged = await save({
      ...settled,
      adjudicationRuntime: runtime,
      readinessDecision: null,
      approvedArtifact: null,
      updatedAt: now,
    });
    const activated = activatedForTransition(staged, now);
    const updated = {
      ...activated,
      state: "revising" as const,
      approval: "rejected" as const,
      round: nextRound,
      comparesFromRound: nextRound,
      bestVersion: null,
      currentStep: "revision" as const,
      readinessDecision: null,
      approvedArtifact: null,
      updatedAt: now,
      adjudicationRuntime: {
        ...runtime,
        pendingRevisionRound: nextRound,
      },
    };
    const saved = await saveAndEmit(updated, "user.adjudicated-revision-requested", {
      revisionKind: "adjudicated",
      findingCount: plan.decisions.length,
      acceptedEffectOverrideCount: acceptedEffectOverrides.length,
    });
    await emit(saved, "state.changed", { to: "revising" });
    return saved;
  };

  const requestRevision = async (
    runId: string,
    revisionOptions: RequestRevisionOptions = {},
  ): Promise<RunSnapshot> => {
    const directionText = normalizeCandidateDirectionText(revisionOptions.candidateDirection);
    const loaded = await loadForAction(runId);
    if (loaded.state !== "awaiting-approval")
      throw new RunTransitionError("Only a run awaiting approval can request revision.");
    if (!hasCompletedIndependentCritique(loaded)) {
      throw new RunTransitionError(
        "A completed independent critic review is required before requesting revision.",
      );
    }
    const now = clock();
    const { extraRound } = revisionOptions;
    const snapshot =
      extraRound === undefined ? loaded : withExtraRound(loaded, extraRound.reservationId, now);
    if (snapshot === undefined) {
      throw new RunTransitionError("One more round is not on offer for this run.");
    }
    if (roundsUsed(snapshot) >= snapshot.budget.maxRounds) {
      throw new RunTransitionError(
        `Maximum round limit reached (${snapshot.budget.maxRounds}). Increase the workspace limit before requesting another revision.`,
      );
    }
    const nextRound = roundsUsed(snapshot) + 1;
    // The engine refuses only a spent limit here; a revision the budget may not finish is caught
    // when it runs and keeps the checked version (#3683).
    const exhaustedReason = budgetReason(snapshot, now);
    if (exhaustedReason !== undefined) {
      throw new RunTransitionError(revisionRefusalText(refusalFor(exhaustedReason)));
    }
    const { candidateDirection: _earlier, ...activated } = activatedForTransition(snapshot, now);
    const updated = {
      ...activated,
      state: "revising" as const,
      approval: "rejected" as const,
      round: nextRound,
      comparesFromRound: nextRound,
      bestVersion: null,
      currentStep: "revision" as const,
      adjudicationRuntime: null,
      readinessDecision: null,
      approvedArtifact: null,
      updatedAt: now,
      ...(directionText === undefined
        ? {}
        : {
            candidateDirection: { round: nextRound, text: directionText, createdAt: now },
          }),
    };
    await saveAndEmit(
      updated,
      "user.revision-requested",
      directionText === undefined
        ? undefined
        : { candidateDirectionCharacters: directionText.length },
    );
    await emit(updated, "state.changed", { to: "revising" });
    return updated;
  };

  const recoverRoundBudget = async (runId: string): Promise<RunSnapshot> => {
    const snapshot = await loadForAction(runId);
    const previousRound = roundBefore(snapshot);
    const currentRoundExecutions = snapshot.executionHistory.filter(
      (execution) => execution.runId === snapshot.runId && execution.round === snapshot.round,
    );
    const previousCritique = snapshot.executionHistory.some(
      (execution) =>
        execution.runId === snapshot.runId &&
        execution.contextSnapshotId === snapshot.contextSnapshotId &&
        execution.round === previousRound &&
        execution.step === "critic" &&
        execution.status === "completed" &&
        structurallyValidCritique(execution.output),
    );
    if (
      snapshot.state !== "awaiting-approval" ||
      snapshot.round <= snapshot.budget.maxRounds ||
      currentRoundExecutions.length > 0 ||
      !previousCritique ||
      snapshot.artifact === null
    ) {
      throw new RunTransitionError("This run is not eligible for round-limit recovery.");
    }
    const now = clock();
    const updated = {
      ...settledForTransition(snapshot, now),
      round: previousRound,
      state: "awaiting-approval" as const,
      currentStep: null,
      approval: "pending" as const,
      readinessDecision: null,
      approvedArtifact: null,
      updatedAt: now,
      lastError: null,
    };
    await saveAndEmit(updated, "user.round-budget-recovered", {
      fromRound: snapshot.round,
      toRound: previousRound,
    });
    return updated;
  };

  const returnToCheckedVersion = async (runId: string): Promise<RunSnapshot> => {
    const snapshot = await loadForAction(runId);
    if (
      snapshot.state !== "awaiting-approval" &&
      snapshot.state !== "provider-error" &&
      snapshot.state !== "stopped"
    ) {
      throw new RunTransitionError(
        "Only a run awaiting approval, stopped, or stopped by a provider error can go back to its last checked version.",
      );
    }
    if (snapshot.state === "awaiting-approval" && hasCompletedIndependentCritique(snapshot)) {
      throw new RunTransitionError("This run's current version is already checked.");
    }
    const checked = newestCheckedVersion(snapshot);
    if (checked === null) {
      throw new RunTransitionError("This run has no checked version to go back to.");
    }
    const now = clock();
    const newest = {
      ...settledForTransition(snapshot, now),
      round: checked.round,
      artifact: checked.artifact,
      findings: checked.findings,
      latestEvaluation: checked.latestEvaluation ?? snapshot.latestEvaluation,
      scoreHistory: checked.scoreHistory,
      checkedVersion: checked,
    };
    const returned = {
      ...settledOnBestVersion(newest, checked),
      setAsideAt: null,
      currentStep: null,
      approvedArtifact: null,
      lastError: null,
    };
    await emit(returned, "user.returned-to-checked-version", {
      fromVersion: snapshot.artifact?.version ?? 0,
      toVersion: returned.artifact?.version ?? checked.artifact.version,
      fromRound: snapshot.round,
      toRound: returned.round,
    });
    return transitionToAwaitingApproval(
      returned,
      "returned-to-checked-version",
      now,
      keptVersionDetails(returned),
    );
  };

  const setAside = async (runId: string, aside: boolean): Promise<RunSnapshot> => {
    const snapshot = await loadForAction(runId);
    if (!setAsideStates.has(snapshot.state)) {
      throw new RunTransitionError("Only a run that ended before approval can be set aside.");
    }
    if ((snapshot.setAsideAt != null) === aside) return snapshot;
    const now = clock();
    return saveAndEmit(
      { ...snapshot, setAsideAt: aside ? now : null, updatedAt: now },
      "user.set-aside",
      {
        aside,
      },
    );
  };

  const events = (runId: string): Promise<readonly RunEvent[]> => options.store.listEvents(runId);

  return {
    begin,
    start,
    run: start,
    resume,
    pause,
    releasePause,
    stop,
    recoverToReview,
    recoverRoundBudget,
    returnToCheckedVersion,
    setAside,
    approve,
    markExported,
    requestRevision,
    requestAdjudicatedRevision,
    events,
  };
}

export interface OrchestrationPort {
  readonly run: (request: OrchestrationRequest) => Promise<RunSnapshot>;
}

export * from "./adjudication.js";
export * from "./automatic-retry.js";
export * from "./autopilot.js";
export * from "./call-cost-budget.js";
export * from "./candidate-direction.js";
export * from "./career-interview-conversation.js";
export * from "./career-interview-method.js";
export { notBefore, notBeforeWithinClockStep } from "./causal-timestamp.js";
export * from "./consensus-stop.js";
export type {
  DraftContinuation,
  DraftContinuationOffer,
} from "./draft-continuation.js";
export { shownRunState, stoppedWithoutDraft } from "./draftless-stop.js";
export * from "./duration-accounting.js";
export {
  budgetBeforeExtras,
  type ExtraRound,
  type ExtraRoundOffer,
  extraRoundOffer,
  extraRoundReservationId,
  reservedRunId,
} from "./extra-round.js";
export * from "./failed-provider-call.js";
export {
  type KeptVersion,
  keptVersion,
  type PassedOverVersion,
  passedOverSnapshot,
  roundBefore,
  roundsUsed,
} from "./kept-version.js";
export * from "./person-hold.js";
export type {
  ApprovedArtifactBinding,
  BuildApplicationReadinessDecisionInput,
  ReadinessOverride,
} from "./readiness.js";
export {
  approvedArtifactBinding,
  assertExactApprovedArtifact,
  buildApplicationReadinessStoppingDecision,
  maximumReadinessOverrideRationaleLength,
  readinessOverrideRationale,
} from "./readiness.js";
export type {
  EarlierPoint,
  EarlierReviews,
  PointReply,
  ReviewVerdict,
} from "./review-agreement.js";
export { type RevisionRefusal, revisionRefusal, revisionRefusalText } from "./revision-refusal.js";
export type {
  SlimArtifactRef,
  SlimExecutionHistoryRef,
  SnapshotReferenceCache,
} from "./run-snapshot-slim.js";
export {
  artifactStorageKey,
  createSnapshotReferenceCache,
  executionStorageKey,
  isSlimSnapshotPayload,
  RunSnapshotReferenceError,
  resolveSnapshotPayload,
  slimSnapshotPayload,
  slimSnapshotShape,
  slimSnapshotWritesDefault,
  snapshotPayloadArtifactId,
} from "./run-snapshot-slim.js";
export * from "./run-transition-error.js";
export { hasUnpricedMeteredCall } from "./unpriced-cost.js";
export type { RetrievalOptions, RetrievalPort, ScoredEvidenceChunk };
