import type { ModelProfileReferences } from "@draft-loop/application/model-profile-selection";
import type { ArtifactSection } from "@draft-loop/artifacts";
import type { ApplicationRunRowView } from "./application-run-list.js";
import type { ApprovalReadiness } from "./approval-readiness.js";
import type { ReviewCoverageView } from "./coverage-contract.js";
import type { EarlierRunView } from "./earlier-run.js";
import type { ExportTemplate } from "./export-template.js";
import type { FindingRequirement } from "./finding-requirement.js";
import type { KeptVersionView } from "./kept-version-contract.js";
import type { ProviderRoutesView } from "./provider-routes.js";
import type { RunApplicationPlanView } from "./run-application-plan.js";
import type { RunAuthorInputView } from "./run-author-input.js";
import type { RunCvSelectionView } from "./run-cv-selection.js";
import type { RunEvidenceModeView } from "./run-evidence-mode.js";
import type { RunInputsView } from "./run-inputs.js";

/**
 * Renderer-safe identity for one immutable writing-policy version.
 *
 * Policy content and source paths deliberately do not have a type here. The
 * desktop can show which version is in force without making ordinary review
 * state a second policy-content transport.
 */
export interface WritingPolicyVersionMetadata {
  readonly checksum: string;
  readonly version: string;
  readonly schemaVersion: number;
  readonly createdAt: string;
  readonly priorChecksum: string | null;
  /**
   * How many runs suggested the preference this version added (#2670). Absent for a version the
   * person wrote by hand.
   */
  readonly suggestedFromRunCount?: number;
}

export interface WritingPolicyIdentity {
  readonly version: string;
  readonly checksum: string;
}

export type WritingPolicyLineage =
  | { readonly kind: "workspace" }
  | {
      readonly kind: "opportunity-override";
      readonly base: WritingPolicyIdentity;
      readonly override: WritingPolicyIdentity;
    };

/** The exact reviewed opportunity a pending override is bound to. */
export interface OpportunityBriefSelection {
  readonly briefId: string;
  readonly version: number;
}

export interface PendingWritingPolicyOverride {
  readonly checksum: string;
  readonly version: string;
  readonly opportunityBrief: OpportunityBriefSelection;
}

export interface RunWritingPolicyProjection {
  readonly effective: WritingPolicyVersionMetadata;
  readonly lineage: WritingPolicyLineage;
  readonly base?: WritingPolicyVersionMetadata;
  readonly override?: WritingPolicyVersionMetadata;
}

export type ReviewRunState =
  | "collecting"
  | "drafting"
  | "reviewing"
  | "revising"
  | "awaiting-approval"
  | "approved"
  | "exported"
  | "paused"
  | "provider-error"
  | "stopped"
  | "budget-exhausted";

export type FindingSeverity = "error" | "warning";
export type FindingCategory = "format" | "factuality" | "coverage" | "evidence" | "quality";
export type FindingDecision = "pending" | "accepted" | "rejected" | "deferred" | "overridden";
export type EvidenceStatus = "supports" | "needs-review" | "disputed";

export interface ReviewEvidence {
  readonly sourcePath: string;
  readonly locator: string;
  readonly excerpt: string;
  readonly status: EvidenceStatus;
}

export interface ReviewClaim {
  readonly id: string;
  readonly text: string;
  readonly status: "unverified" | "verified" | "disputed";
  readonly evidence: readonly ReviewEvidence[];
  /** Further distinct excerpts linked to the claim that the review does not send. */
  readonly moreEvidence?: number;
}

export interface ReviewBlock {
  readonly id: string;
  readonly type: "paragraph" | "bullet";
  readonly text: string;
  readonly claimIds: readonly string[];
  /** The text is the candidate's own: an edit recorded in the review or applied at approval. */
  readonly edited?: boolean;
  /**
   * The candidate added this line in the review. `afterBlockId` names the block it follows while
   * the addition is only recorded; approval makes it a block of the draft.
   */
  readonly added?: {
    readonly additionId: string;
    readonly afterBlockId?: string;
    /** The accomplishment a recorded line is built from; a rewording names it again. */
    readonly profileId?: string;
    readonly entryId?: string;
  };
}

export interface ReviewSection {
  readonly id: string;
  readonly title: string;
  readonly kind?: ArtifactSection["kind"];
  readonly blocks: readonly ReviewBlock[];
}

export interface ReviewArtifact {
  readonly id: string;
  readonly version: number;
  readonly createdAt: string;
  readonly sections: readonly ReviewSection[];
  readonly claims: readonly ReviewClaim[];
}

export interface ReviewFinding {
  readonly id: string;
  readonly code: string;
  readonly category: FindingCategory;
  readonly severity: FindingSeverity;
  readonly message: string;
  readonly decision: FindingDecision;
  readonly agreement: "critic-only" | "author-and-critic" | "user-disputed";
  readonly rationale?: string;
  readonly claimId?: string;
  readonly sectionId?: string;
  /** The job requirement a coverage finding is about, resolved by the host. */
  readonly requirement?: FindingRequirement;
  /** True when it blocked the version before this one too, so the last revision left it unfixed. */
  readonly returned?: boolean;
}

/**
 * What independence the run recorded, as the approval surface must read it.
 *
 * Mirrors the domain's `IndependentReviewRecord` structurally rather than
 * importing it: this model is the renderer's own vocabulary and carries no
 * dependency on the domain package. It is a claim the operator made, not a
 * measurement, so every field is reported rather than reduced to a verdict.
 */
export interface IndependentReviewView {
  readonly authorLineage: string;
  readonly criticLineage: string;
  readonly lineagesDistinct: boolean;
  /** Whether independent review was demanded for this run. */
  readonly required: boolean;
  /** Operator prose; present only when a shared lineage was actually overridden. */
  readonly overrideRationale: string | null;
}

export interface ProviderExposureView {
  readonly author: { readonly company: string; readonly model: string };
  readonly critic: { readonly company: string; readonly model: string };
  readonly transmissionAllowed: boolean;
  readonly sensitiveData: boolean;
  readonly requestedRetention: "ephemeral-request" | "provider-default" | "not-allowed";
  /**
   * Null when the run recorded no independence claim, which is the honest
   * reading for a run started before independence was recorded. It is not the
   * same as "not independent", and a reader must not collapse the two.
   */
  readonly independentReview: IndependentReviewView | null;
}

export type ProviderFailureAction = "retry" | "return-to-review" | "stop";

/**
 * What happened to the member's credits when the service's own provider account ran out: the
 * review's credits went back, they stay used because a draft exists, or only a bought extra
 * round's went back.
 */
export type ServiceCreditOutcome = "returned" | "used" | "extra-round-returned";

export interface ProviderFailureView {
  readonly code:
    | "authentication"
    | "permission"
    | "rate-limit"
    | "quota-exhausted"
    | "usage-limit"
    | "timeout"
    | "cancelled"
    | "transient"
    | "invalid-request"
    | "invalid-response"
    | "policy"
    | "unknown";
  readonly explanation: string;
  readonly provider: string;
  readonly model: string;
  readonly step: "author" | "critic" | "revision";
  /** Whose call failed: the critic's plan review fails the author step, for one. */
  readonly role: "author" | "critic";
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly retryAvailable: boolean;
  /**
   * The host retries the step without the person, as the hosted worker does (#1764). Never
   * together with `retryAvailable`.
   */
  readonly automaticRetry: boolean;
  readonly retryNotBefore: string | null;
  readonly availableActions: readonly ProviderFailureAction[];
  readonly diagnostics: readonly ProviderFailureDiagnostic[];
  /** Present when the service's own provider account ran out, which the person can't fix. */
  readonly serviceCredit?: ServiceCreditOutcome;
}

export interface ProviderFailureDiagnostic {
  readonly code: string;
  readonly path: string;
}

export interface ProviderTransmissionIdentity {
  readonly company: string;
  readonly model: string;
  readonly endpoint: string;
}

export interface ProviderTransmissionPolicy {
  readonly dataClass: "candidate-application-material" | "synthetic-demo-material";
  readonly transmissionScope: readonly [
    "job description and requirements",
    "candidate source manifest",
    "selected candidate-source excerpts",
    "candidate-approved writing policy when configured",
    "current draft and structured findings",
  ];
  readonly excludedScope: readonly ["complete candidate corpus"];
  readonly author: ProviderTransmissionIdentity;
  readonly critic: ProviderTransmissionIdentity;
  readonly retentionPreference: "ephemeral-request" | "provider-default" | "not-allowed";
  readonly budget: {
    readonly maxRounds: number;
    readonly maxCostUsd: number | null;
    readonly maxDurationMs: number | null;
  };
}

export interface ProviderTransmissionPreflight extends ProviderTransmissionPolicy {
  readonly required: boolean;
  readonly fingerprint: string;
  readonly acknowledged: boolean;
  readonly acknowledgedAt: string | null;
}

export interface ReviewEvaluation {
  readonly ready: boolean;
  readonly stopReason: string;
  readonly scores: Readonly<Record<string, number>>;
}

export interface WorkspaceReadiness {
  readonly fixtureMode: boolean;
  readonly jobDescriptionReady: boolean;
  readonly evidenceSourceCount: number;
  readonly writingPolicyStatus: "none" | "active" | "unavailable";
  /** Active policy identity; policy content is never part of ordinary state. */
  readonly writingPolicy: WritingPolicyVersionMetadata | null;
  /** Ordered oldest-to-newest immutable policy identities. */
  readonly writingPolicyHistory?: readonly WritingPolicyVersionMetadata[];
  /** Pending local override, only while its reviewed binding remains valid. */
  readonly pendingWritingPolicyOverride?: PendingWritingPolicyOverride | null;
  /** Current reviewed opportunity selection, if one exists. */
  readonly reviewedOpportunity?: OpportunityBriefSelection | null;
  /**
   * Why the local parser cannot split the job description into requirements, or `null`. Reported
   * even when a reviewed brief makes it moot, so starting from the raw job text can be blocked.
   */
  readonly jobRequirementProblem?: string | null;
  readonly retrievalStatus: "not-indexed" | "matched" | "fallback" | "no-query" | "unavailable";
  readonly indexedEvidenceChunkCount: number;
  readonly selectedEvidenceChunkCount: number;
  readonly selectedEvidenceSourceCount: number;
  /** Sections this workspace requires, so the candidate can see them before a run. */
  readonly requiredSections: readonly string[];
  /** Whether runs revise unattended up to the round limit, pausing only on conflicts. */
  readonly autopilot?: boolean;
  readonly ready: boolean;
  readonly nextSteps: readonly string[];
}

export interface ReviewEvent {
  readonly id: string;
  readonly label: string;
  readonly state: ReviewRunState;
  readonly createdAt: string;
}

/** The run's switch to a fallback critic after a provider error it could not wait out (#3123). */
export interface CriticFallbackView {
  readonly fromProvider: string;
  readonly fromModel: string;
  readonly toProvider: string;
  readonly toModel: string;
  /** The provider error class of the first failure, such as `quota-exhausted`. */
  readonly errorClass: string;
  /** The round whose critic call failed first. */
  readonly round: number;
  /** True when the fallback critic is from the author's company. */
  readonly sameCompanyAsAuthor: boolean;
}

/** A call Claude declined and the deployment's fallback model answered instead (#3120). */
export interface RefusalFallbackView {
  readonly step: "author" | "critic" | "revision";
  readonly round: number;
  readonly fromModel: string;
  readonly toModel: string;
  /** The refusal's category token, such as `cyber`; null when Claude gave none. */
  readonly category: string | null;
}

/** Why a paused run waits: the provider's subscription usage limit, with when it resets. */
export interface UsageLimitView {
  readonly provider: string;
  readonly model: string;
  readonly step: "author" | "critic" | "revision";
  /** ISO time the limit resets, or `null` when the provider did not report a valid one. */
  readonly resetsAt: string | null;
}

export interface ReviewExecutionView {
  readonly status: "idle" | "running" | "interrupted";
  readonly step: "author" | "critic" | "revision" | null;
  readonly provider: string | null;
  readonly model: string | null;
  readonly attempt: number | null;
  readonly elapsedMs: number;
  /**
   * The time limit each provider call has on the executing step's route, or `null` when the route
   * sets none. Absent means the same as `null`.
   */
  readonly callLimitMs?: number | null;
  /** What is left of the whole run's duration budget, or `null` when the run has none. */
  readonly timeoutRemainingMs: number | null;
  /**
   * Why the last attempt to continue this run in the background failed before it could make
   * progress, when it did. Only set while the run is interrupted.
   */
  readonly failure?: string;
}

export interface ReviewScreenState {
  readonly workspaceId: string;
  /** The person's name for the workspace, or its folder name when none was set. */
  readonly workspaceName?: string;
  readonly runId: string;
  readonly state: ReviewRunState;
  readonly execution: ReviewExecutionView;
  readonly round: number;
  readonly approval: "pending" | "approved" | "rejected";
  /** Safe persisted readiness blockers bound to this exact artifact, when available. */
  readonly approvalReadiness?: ApprovalReadiness | null;
  readonly reviewComplete: boolean;
  /**
   * The newest version a critique finished on, which the run can go back to and approve (#3685);
   * null without one, absent when the host does not say.
   */
  readonly checkedVersion?: number | null;
  /** Set while the review rests on an earlier version it kept over a later, weaker one (#4007). */
  readonly keptVersion?: KeptVersionView | null;
  /** Whether the person left this ended run as it is (#3687); absent when the host does not say. */
  readonly setAside?: boolean;
  /**
   * Which of the run's limits leaves no room for another revision while it waits for approval
   * (#3699): its rounds, its cost budget or its time limit; null while one fits, absent when the
   * host does not say.
   */
  readonly revisionBlocked?: RevisionBlock | null;
  /**
   * One more round the person can buy when the run's limits leave no room for a revision (#3649);
   * null or absent when none is on offer. While it is set, `revisionBlocked` is null and the round
   * limit counts the round on offer, so every screen treats a revision as possible.
   */
  readonly extraRound?: ExtraRoundOfferView | null;
  readonly totalCostUsd: number;
  /** Model calls with no estimated cost, which `totalCostUsd` leaves out; absent when not counted. */
  readonly unpricedCallCount?: number;
  readonly budgetUsd: number | null;
  readonly providerExposure: ProviderExposureView;
  readonly providerTransmissionPreflight: ProviderTransmissionPreflight;
  /** How the host reaches Anthropic and OpenAI on a new run; absent when the host did not say. */
  readonly providerRoutes?: ProviderRoutesView;
  readonly providerFailure: ProviderFailureView | null;
  /** Set while the run is paused on a subscription usage limit; absent otherwise. */
  readonly usageLimit?: UsageLimitView | null;
  /** Set when the run's critic switched to the deployment's fallback critic; absent otherwise. */
  readonly criticFallback?: CriticFallbackView | null;
  /** The calls Claude declined that its fallback model answered; absent or empty when none. */
  readonly refusalFallbacks?: readonly RefusalFallbackView[];
  readonly previousArtifact: ReviewArtifact | null;
  readonly artifact: ReviewArtifact;
  readonly findings: readonly ReviewFinding[];
  readonly evaluation: ReviewEvaluation;
  readonly events: readonly ReviewEvent[];
  readonly exportPath: string | null;
  /**
   * A note about the export just made, such as an estimated-length warning. Set only on the
   * response to an export; absent or null otherwise.
   */
  readonly exportNote?: string | null;
  /** The latest same-round critic coverage judgement; null when none was recorded. */
  readonly coverage?: ReviewCoverageView | null;
  /** Safe effective/base/override policy projection for this run. */
  readonly writingPolicy?: RunWritingPolicyProjection | null;
  /** The evidence mode this run recorded; absent for retrieval runs, which record none. */
  readonly evidenceMode?: RunEvidenceModeView | null;
  /** What the run's latest author step was sent; absent for runs that recorded none. */
  readonly authorInput?: RunAuthorInputView | null;
  /** The reviewed application's runs, newest first; absent outside an application. */
  readonly applicationRuns?: readonly ApplicationRunRowView[] | null;
  /** The brief and career profile version this run recorded at start; absent without a context. */
  readonly runInputs?: RunInputsView | null;
  /** The plan the run made before drafting (themes, what leads, what is cut); absent if it made none. */
  readonly applicationPlan?: RunApplicationPlanView | null;
  /** The accomplishments the run selected from the ledger before drafting; absent if it did not. */
  readonly cvSelection?: RunCvSelectionView | null;
  /** Set when this is an earlier run of the application: it is shown read-only. */
  readonly earlierRun?: EarlierRunView | null;
  /** Profile suggestions this run's approval edits filed that still wait (#3168); absent if none. */
  readonly profileSuggestions?: ReviewProfileSuggestionsView | null;
  readonly setup: WorkspaceReadiness;
}

export interface ReviewProfileSuggestionsView {
  /** Pending suggestions this run filed, at least one. */
  readonly pending: number;
}

/** Exact reviewed canonical profile selected for the next new run. */
export interface CandidateProfileSelection {
  readonly profileId: string;
  readonly version: number;
}

export type ReviewAction =
  | {
      readonly type: "finding-decision";
      readonly findingId: string;
      readonly decision: FindingDecision;
      readonly rationale?: string;
    }
  | {
      /** The same decision on several findings, saved in one request where the host can (#3680). */
      readonly type: "finding-decisions";
      readonly findingIds: readonly string[];
      readonly decision: FindingDecision;
      readonly rationale?: string;
    }
  | { readonly type: "edit-block"; readonly blockId: string; readonly text: string }
  /** Adds a line built from one accomplishment after a block, or rewords a line already added. */
  | {
      readonly type: "add-line";
      readonly additionId: string;
      readonly profileId: string;
      readonly entryId: string;
      readonly afterBlockId: string;
      readonly text: string;
    }
  | { readonly type: "remove-added-line"; readonly additionId: string }
  | { readonly type: "pause" }
  | { readonly type: "acknowledge-provider-transmission"; readonly fingerprint: string }
  | {
      readonly type: "start";
      readonly candidateProfile?: CandidateProfileSelection;
      readonly modelProfiles?: ModelProfileReferences;
      /**
       * Start from the raw job description even when a reviewed requirements brief exists.
       * Omit to use the reviewed brief when there is one.
       */
      readonly requirementsSource?: "job-description";
      /**
       * Write the draft to one page or two (#1366). The host saves it as the writing policy's
       * page target before the run starts; omit to keep the policy's own target.
       */
      readonly pageTarget?: "one-page" | "two-page";
      /**
       * Turn the workspace's autopilot on before the run starts (#3602): on the simple path a
       * run revises on its own and pauses only for what the person must settle.
       */
      readonly autopilot?: true;
    }
  | { readonly type: "resume" }
  | { readonly type: "recover-to-review" }
  | { readonly type: "set-aside"; readonly aside: boolean }
  | { readonly type: "recover-round-limit" }
  | { readonly type: "stop" }
  | {
      readonly type: "request-revision";
      /** The candidate's short direction for the author of the next round; never evidence. */
      readonly candidateDirection?: string;
      /** Buys the round on offer past the run's limits, at the price shown (#3649). */
      readonly extraRound?: true;
    }
  | { readonly type: "set-autopilot"; readonly enabled: boolean }
  | {
      readonly type: "approve";
      /** Reason for approving past failing final CV checks, recorded with the approval. */
      readonly readinessOverrideRationale?: string;
    }
  | {
      readonly type: "export";
      readonly format?: ExportFormat;
      /** The rendering template; Classic, the default, is sent without one. */
      readonly template?: ExportTemplate;
    };

/** The formats an approved artifact can be exported to; Markdown is the default. */
export const exportFormats = ["markdown", "docx", "pdf"] as const;
export type ExportFormat = (typeof exportFormats)[number];

export const exportFormatLabels: Readonly<Record<ExportFormat, string>> = {
  markdown: "Markdown",
  docx: "DOCX",
  pdf: "PDF",
};

/** The file extension an export in this format is saved with. */
export const exportFormatExtensions: Readonly<Record<ExportFormat, string>> = {
  markdown: "md",
  docx: "docx",
  pdf: "pdf",
};

export interface ReviewScreenPort {
  readonly load: () => Promise<ReviewScreenState>;
  readonly dispatch: (state: ReviewScreenState, action: ReviewAction) => Promise<ReviewScreenState>;
  /**
   * True when the host has no file to write an export to, as on the hosted service: an export is
   * downloaded by the browser instead of saved through a Save As dialog.
   */
  readonly exportsDownload?: boolean;
  readonly addUrl?: (
    target: "evidence" | "job-description",
    url: string,
  ) => Promise<ReviewScreenState>;
}

export type ReviewValidationStatus = "blocked" | "warnings" | "clear";

export interface ReviewFindingSummary {
  readonly unresolved: readonly ReviewFinding[];
  readonly blocking: readonly ReviewFinding[];
  readonly warnings: readonly ReviewFinding[];
  readonly status: ReviewValidationStatus;
}

/**
 * Accepting a blocking finding records agreement with the critique; it does
 * not make the current artifact safe to approve. A later artifact revision
 * gets a new finding identity, while rejection and a reasoned override close
 * the finding on the current artifact.
 */
export function isUnresolvedFinding(finding: ReviewFinding): boolean {
  return (
    finding.decision === "pending" ||
    finding.decision === "deferred" ||
    (finding.severity === "error" && finding.decision === "accepted")
  );
}

export function reviewFindingSummary(state: ReviewScreenState): ReviewFindingSummary {
  const unresolved = state.findings.filter(isUnresolvedFinding);
  const blocking = unresolved.filter((finding) => finding.severity === "error");
  const warnings = unresolved.filter((finding) => finding.severity === "warning");
  return {
    unresolved,
    blocking,
    warnings,
    status: blocking.length > 0 ? "blocked" : warnings.length > 0 ? "warnings" : "clear",
  };
}

export function unresolvedBlockingFindings(state: ReviewScreenState): readonly ReviewFinding[] {
  return reviewFindingSummary(state).blocking;
}

/** What one more round costs, in credits. */
export interface ExtraRoundOfferView {
  readonly credits: number;
}

/** A limit that refuses another revision: the run's rounds, its cost budget or its time limit. */
export type RevisionBlock = "rounds" | "cost" | "time";

/** Whether this run can take no more revisions while it waits for approval. */
export function revisionClosed(
  state: Pick<ReviewScreenState, "round" | "revisionBlocked" | "providerTransmissionPreflight">,
): boolean {
  return (
    state.round >= state.providerTransmissionPreflight.budget.maxRounds ||
    (state.revisionBlocked ?? null) !== null
  );
}

export function roundLimitRecoveryRequired(state: ReviewScreenState): boolean {
  return (
    state.state === "awaiting-approval" &&
    !state.reviewComplete &&
    state.round > state.providerTransmissionPreflight.budget.maxRounds
  );
}

export function reduceReviewState(
  state: ReviewScreenState,
  action: ReviewAction,
): ReviewScreenState {
  switch (action.type) {
    case "finding-decision":
      if (action.decision === "overridden" && (action.rationale ?? "").trim() === "") return state;
      return {
        ...state,
        findings: state.findings.map((finding) =>
          finding.id === action.findingId
            ? {
                ...finding,
                decision: action.decision,
                ...(action.rationale === undefined ? {} : { rationale: action.rationale }),
              }
            : finding,
        ),
      };
    case "finding-decisions":
      return action.findingIds.reduce(
        (next, findingId) =>
          reduceReviewState(next, {
            type: "finding-decision",
            findingId,
            decision: action.decision,
            ...(action.rationale === undefined ? {} : { rationale: action.rationale }),
          }),
        state,
      );
    case "edit-block":
      return {
        ...state,
        artifact: {
          ...state.artifact,
          sections: state.artifact.sections.map((section) => ({
            ...section,
            blocks: section.blocks.map((block) =>
              block.id === action.blockId ? { ...block, text: action.text } : block,
            ),
          })),
        },
      };
    case "add-line": {
      const id = `candidate-added-${action.additionId}`;
      const line: ReviewBlock = {
        id,
        type: "bullet",
        text: action.text,
        claimIds: [],
        added: {
          additionId: action.additionId,
          afterBlockId: action.afterBlockId,
          profileId: action.profileId,
          entryId: action.entryId,
        },
      };
      return {
        ...state,
        artifact: {
          ...state.artifact,
          sections: state.artifact.sections.map((section) => ({
            ...section,
            blocks: section.blocks
              .filter((block) => block.id !== id)
              .flatMap((block) => (block.id === action.afterBlockId ? [block, line] : [block])),
          })),
        },
      };
    }
    case "remove-added-line":
      return {
        ...state,
        artifact: {
          ...state.artifact,
          sections: state.artifact.sections.map((section) => ({
            ...section,
            blocks: section.blocks.filter((block) => block.added?.additionId !== action.additionId),
          })),
        },
      };
    case "pause":
      return state.state === "approved" || state.state === "exported"
        ? state
        : { ...state, state: "paused", execution: { ...state.execution, status: "idle" } };
    case "acknowledge-provider-transmission":
      if (
        !state.providerTransmissionPreflight.required ||
        action.fingerprint !== state.providerTransmissionPreflight.fingerprint
      ) {
        return state;
      }
      return {
        ...state,
        providerExposure: { ...state.providerExposure, transmissionAllowed: true },
        providerTransmissionPreflight: {
          ...state.providerTransmissionPreflight,
          acknowledged: true,
          acknowledgedAt: new Date().toISOString(),
        },
      };
    case "set-autopilot":
      return { ...state, setup: { ...state.setup, autopilot: action.enabled } };
    case "start":
      return state.state === "collecting" && state.setup.ready
        ? { ...state, state: "drafting", execution: { ...state.execution, status: "running" } }
        : state;
    case "resume":
      return state.state === "paused" ||
        (state.state === "provider-error" && state.providerFailure?.retryAvailable === true)
        ? {
            ...state,
            state: "reviewing",
            providerFailure: null,
            usageLimit: null,
            execution: { ...state.execution, status: "running" },
          }
        : state;
    case "set-aside":
      return { ...state, setAside: action.aside };
    case "recover-to-review":
      return state.state === "provider-error" &&
        state.reviewComplete &&
        state.providerFailure?.availableActions.includes("return-to-review")
        ? { ...state, state: "awaiting-approval", providerFailure: null }
        : state;
    case "recover-round-limit":
      return roundLimitRecoveryRequired(state)
        ? {
            ...state,
            round: state.round - 1,
            reviewComplete: true,
            evaluation: { ...state.evaluation, stopReason: "round-limit-recovered" },
          }
        : state;
    case "stop":
      return state.state === "provider-error" || state.execution.status !== "idle"
        ? {
            ...state,
            state: "stopped",
            providerFailure: null,
            execution: { ...state.execution, status: "idle" },
          }
        : state;
    case "request-revision":
      return state.state === "awaiting-approval" && state.reviewComplete
        ? { ...state, state: "revising", approval: "rejected", round: state.round + 1 }
        : state;
    case "approve":
      return state.state === "awaiting-approval" &&
        state.reviewComplete &&
        unresolvedBlockingFindings(state).length === 0
        ? { ...state, state: "approved", approval: "approved" }
        : state;
    case "export":
      return (state.state === "approved" || state.state === "exported") && state.reviewComplete
        ? {
            ...state,
            state: "exported",
            exportPath: `exports/${state.runId}.${exportFormatExtensions[action.format ?? "markdown"]}`,
          }
        : state;
  }
}

const evidence = (status: EvidenceStatus = "supports"): ReviewEvidence => ({
  sourcePath: "evidence/resume.md",
  locator: "lines 12-15",
  excerpt: "Synthetic evidence reference for the review fixture.",
  status,
});

export function createFixtureReviewState(): ReviewScreenState {
  const previousArtifact: ReviewArtifact = {
    id: "artifact-1",
    version: 1,
    createdAt: "2026-08-12T10:00:00.000Z",
    sections: [
      {
        id: "summary-1",
        title: "Summary",
        blocks: [
          {
            id: "summary-block-1",
            type: "paragraph",
            text: "TypeScript engineer with systems experience.",
            claimIds: ["claim-1"],
          },
        ],
      },
    ],
    claims: [
      {
        id: "claim-1",
        text: "TypeScript engineer with systems experience.",
        status: "verified",
        evidence: [evidence()],
      },
    ],
  };
  const artifact: ReviewArtifact = {
    id: "artifact-2",
    version: 2,
    createdAt: "2026-08-12T10:05:00.000Z",
    sections: [
      {
        id: "summary-2",
        title: "Summary",
        blocks: [
          {
            id: "summary-block-2",
            type: "paragraph",
            text: "TypeScript systems engineer focused on reliable local-first products.",
            claimIds: ["claim-2"],
          },
        ],
      },
      {
        id: "experience-2",
        title: "Experience",
        blocks: [
          {
            id: "experience-block-2",
            type: "bullet",
            text: "Led a 40% improvement in deployment speed.",
            claimIds: ["claim-3"],
          },
        ],
      },
    ],
    claims: [
      {
        id: "claim-2",
        text: "TypeScript systems engineer.",
        status: "verified",
        evidence: [evidence()],
      },
      {
        id: "claim-3",
        text: "Led a 40% improvement in deployment speed.",
        status: "unverified",
        evidence: [],
      },
    ],
  };
  return {
    workspaceId: "workspace-demo",
    runId: "run-demo-1",
    state: "paused",
    execution: {
      status: "idle",
      step: null,
      provider: null,
      model: null,
      attempt: null,
      elapsedMs: 0,
      timeoutRemainingMs: null,
    },
    round: 2,
    approval: "pending",
    reviewComplete: true,
    totalCostUsd: 0.042,
    budgetUsd: 0.25,
    providerExposure: {
      author: { company: "Anthropic", model: "claude-sonnet-4-5" },
      critic: { company: "OpenAI", model: "gpt-5" },
      transmissionAllowed: false,
      sensitiveData: true,
      requestedRetention: "not-allowed",
      independentReview: {
        authorLineage: "anthropic:claude-sonnet-4-5",
        criticLineage: "openai:gpt-5",
        lineagesDistinct: true,
        required: true,
        overrideRationale: null,
      },
    },
    providerTransmissionPreflight: {
      required: false,
      fingerprint: "fixture-local-only",
      acknowledged: true,
      acknowledgedAt: null,
      dataClass: "synthetic-demo-material",
      transmissionScope: [
        "job description and requirements",
        "candidate source manifest",
        "selected candidate-source excerpts",
        "candidate-approved writing policy when configured",
        "current draft and structured findings",
      ],
      excludedScope: ["complete candidate corpus"],
      author: {
        company: "Anthropic",
        model: "claude-sonnet-4-5",
        endpoint: "local fixture (no network)",
      },
      critic: {
        company: "OpenAI",
        model: "gpt-5",
        endpoint: "local fixture (no network)",
      },
      retentionPreference: "not-allowed",
      budget: { maxRounds: 2, maxCostUsd: 0.25, maxDurationMs: null },
    },
    providerFailure: null,
    previousArtifact,
    artifact,
    findings: [
      {
        id: "finding-unsupported-claim",
        code: "unsupported-claim",
        category: "factuality",
        severity: "error",
        message: "A quantified claim is not linked to candidate-provided source material.",
        decision: "pending",
        agreement: "critic-only",
        claimId: "claim-3",
        sectionId: "experience-2",
      },
      {
        id: "finding-coverage",
        code: "uncovered-requirement",
        category: "coverage",
        severity: "warning",
        message: "One job requirement remains only partially covered.",
        decision: "pending",
        agreement: "author-and-critic",
      },
    ],
    evaluation: {
      ready: false,
      stopReason: "blocked-findings",
      scores: { relevance: 0.82, evidence: 0.5, accuracy: 0.65, credibility: 0.5 },
    },
    events: [
      {
        id: "event-1",
        label: "Author draft completed",
        state: "drafting",
        createdAt: "2026-08-12T10:01:00.000Z",
      },
      {
        id: "event-2",
        label: "Critic found an unsupported claim",
        state: "reviewing",
        createdAt: "2026-08-12T10:04:00.000Z",
      },
      {
        id: "event-3",
        label: "Run paused by user",
        state: "paused",
        createdAt: "2026-08-12T10:05:00.000Z",
      },
    ],
    exportPath: null,
    setup: {
      fixtureMode: true,
      jobDescriptionReady: true,
      evidenceSourceCount: 1,
      writingPolicyStatus: "none",
      writingPolicy: null,
      retrievalStatus: "matched",
      indexedEvidenceChunkCount: 2,
      selectedEvidenceChunkCount: 1,
      selectedEvidenceSourceCount: 1,
      requiredSections: ["Summary", "Experience"],
      ready: true,
      nextSteps: [],
    },
  };
}

export function createFixtureReviewPort(): ReviewScreenPort {
  return {
    load: async () => createFixtureReviewState(),
    dispatch: async (state, action) => reduceReviewState(state, action),
  };
}
