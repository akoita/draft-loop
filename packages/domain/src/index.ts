import { contextSnapshotReferences } from "./context-snapshot-references.js";
import type { ModelSelection, ModelSelectionInput } from "./model-selection.js";
import {
  maximumModelLineageLength,
  normalizeLineageLabel,
  normalizeModelSelection,
  validateModelSelection,
} from "./model-selection.js";
import {
  addIssue,
  cloneAndFreeze,
  isIsoTimestamp,
  isNonEmptyString,
  isRecord,
} from "./semantic-validation-helpers.js";

export * from "./canonical-candidate-profile.js";

export type { ModelSelection, ModelSelectionInput };
export { maximumModelLineageLength, normalizeLineageLabel };

export const workflowStates = [
  "collecting",
  "ingesting",
  "drafting",
  "reviewing",
  "revising",
  "awaiting-approval",
  "approved",
  "exported",
  "paused",
  "stopped",
  "budget-exhausted",
] as const;

export type WorkflowState = (typeof workflowStates)[number];

type Brand<T, Name extends string> = T & { readonly __brand: Name };

export type WorkspaceId = Brand<string, "WorkspaceId">;
export type ContextSnapshotId = Brand<string, "ContextSnapshotId">;
export type JobRequirementId = Brand<string, "JobRequirementId">;
export type EvidenceSourceId = Brand<string, "EvidenceSourceId">;
export type ProfileId = Brand<string, "ProfileId">;
/** Canonical profiles use the existing profile identity brand. */
export type CanonicalCandidateProfileId = ProfileId;
export type CandidateKnowledgeStoreId = Brand<string, "CandidateKnowledgeStoreId">;
export type CandidateKnowledgeBaseId = Brand<string, "CandidateKnowledgeBaseId">;
export type CandidateKnowledgeSourceId = Brand<string, "CandidateKnowledgeSourceId">;
export type CandidateKnowledgeSourceVersionId = Brand<string, "CandidateKnowledgeSourceVersionId">;

export interface WorkspaceIdentity {
  readonly id: WorkspaceId;
}

export interface Workspace extends WorkspaceIdentity {
  readonly state: WorkflowState;
}

export function createWorkspace(id: string): Workspace {
  if (id.trim() === "") {
    throw new Error("A workspace id is required.");
  }

  return { id: id as WorkspaceId, state: "collecting" };
}

export const candidateKnowledgeBaseStates = ["active", "archived"] as const;
export type CandidateKnowledgeBaseState = (typeof candidateKnowledgeBaseStates)[number];

export const candidateKnowledgeSourceKinds = ["file", "url"] as const;
export type CandidateKnowledgeSourceKind = (typeof candidateKnowledgeSourceKinds)[number];

export interface CandidateKnowledgeSource {
  readonly id: CandidateKnowledgeSourceId;
  readonly knowledgeBaseId: CandidateKnowledgeBaseId;
  readonly kind: CandidateKnowledgeSourceKind;
  readonly displayName: string;
  readonly createdAt: string;
}

export interface CandidateKnowledgeSourceInput {
  readonly knowledgeBaseId: string;
  readonly kind: CandidateKnowledgeSourceKind;
  readonly displayName: string;
}

function requireCandidateKnowledgeSourceText(value: string, field: string): string {
  const normalized = value.trim();
  if (normalized === "") {
    throw new Error(`A candidate knowledge source ${field} is required.`);
  }
  return normalized;
}

function requireCandidateKnowledgeSourceTimestamp(value: string, field: string): string {
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
    Number.isNaN(Date.parse(value))
  ) {
    throw new Error(`Candidate knowledge source ${field} must be a valid ISO timestamp.`);
  }
  return value;
}

export function createCandidateKnowledgeSource(
  id: string,
  input: CandidateKnowledgeSourceInput,
  createdAt = new Date().toISOString(),
): CandidateKnowledgeSource {
  if (!candidateKnowledgeSourceKinds.includes(input.kind)) {
    throw new Error(
      `Candidate knowledge source kind must be one of: ${candidateKnowledgeSourceKinds.join(", ")}.`,
    );
  }
  return {
    id: requireCandidateKnowledgeSourceText(id, "id") as CandidateKnowledgeSourceId,
    knowledgeBaseId: requireCandidateKnowledgeSourceText(
      input.knowledgeBaseId,
      "knowledge base id",
    ) as CandidateKnowledgeBaseId,
    kind: input.kind,
    displayName: requireCandidateKnowledgeSourceText(input.displayName, "display name"),
    createdAt: requireCandidateKnowledgeSourceTimestamp(createdAt, "createdAt"),
  };
}

export const candidateKnowledgeSelectionSnapshotSchemaVersion = 1 as const;
export type CandidateKnowledgeSelectionSnapshotSchemaVersion =
  typeof candidateKnowledgeSelectionSnapshotSchemaVersion;

export const candidateKnowledgeSelectionLifecycleObservationStatuses = [
  "current",
  "changed",
  "missing",
  "inaccessible",
  "unbound",
] as const;
export type CandidateKnowledgeSelectionLifecycleObservationStatus =
  (typeof candidateKnowledgeSelectionLifecycleObservationStatuses)[number];

export interface CandidateKnowledgeSelectionLifecycleObservationRevision {
  readonly observedVersionId: string;
  readonly status: CandidateKnowledgeSelectionLifecycleObservationStatus;
  readonly checkedAt: string;
  readonly lastRefreshedVersionId: string | null;
  readonly lastRefreshedAt: string | null;
  readonly stale: boolean;
}

export interface CandidateKnowledgeSelectionLifecycleRetirementRevision {
  readonly retiredAt: string;
  readonly reason: "user-requested";
}

export interface CandidateKnowledgeSelectionLifecycleDirectoryRevision {
  readonly directoryId: string;
  readonly rootRevision: number;
  readonly rootBoundAt: string;
  readonly memberRevision: number;
  readonly memberBoundAt: string;
}

export interface CandidateKnowledgeSelectionLifecycleRevision {
  readonly knowledgeBaseState: CandidateKnowledgeBaseState;
  readonly knowledgeBaseArchivedAt: string | null;
  readonly versionId: string;
  readonly version: number;
  readonly createdAt: string;
  readonly managed: boolean;
  readonly originBoundAt: string | null;
  readonly observation: CandidateKnowledgeSelectionLifecycleObservationRevision | null;
  readonly retirement: CandidateKnowledgeSelectionLifecycleRetirementRevision | null;
  readonly provenanceFetchedAt: string | null;
  readonly directory: CandidateKnowledgeSelectionLifecycleDirectoryRevision | null;
}

export interface CandidateKnowledgeSelectionLifecycleRevisionInput
  extends CandidateKnowledgeSelectionLifecycleRevision {}

export interface CandidateKnowledgeSelectionSnapshotSourceInput {
  readonly sourceId: string;
  readonly versionId: string;
  readonly lifecycleRevision: CandidateKnowledgeSelectionLifecycleRevisionInput;
}

export interface CandidateKnowledgeSelectionSnapshotEntryInput {
  readonly storeId: string;
  readonly knowledgeBaseId: string;
  readonly sources: readonly CandidateKnowledgeSelectionSnapshotSourceInput[];
}

export interface CandidateKnowledgeSelectionSnapshotInput {
  readonly schemaVersion?: number;
  readonly capturedAt: string;
  readonly entries: readonly CandidateKnowledgeSelectionSnapshotEntryInput[];
}

export interface CandidateKnowledgeSelectionSnapshotSource {
  readonly sourceId: CandidateKnowledgeSourceId;
  readonly versionId: CandidateKnowledgeSourceVersionId;
  readonly lifecycleRevision: CandidateKnowledgeSelectionLifecycleRevision;
}

export interface CandidateKnowledgeSelectionSnapshotEntry {
  readonly storeId: CandidateKnowledgeStoreId;
  readonly knowledgeBaseId: CandidateKnowledgeBaseId;
  readonly sources: readonly CandidateKnowledgeSelectionSnapshotSource[];
}

export interface CandidateKnowledgeSelectionSnapshot {
  readonly schemaVersion: CandidateKnowledgeSelectionSnapshotSchemaVersion;
  readonly capturedAt: string;
  readonly entries: readonly CandidateKnowledgeSelectionSnapshotEntry[];
}

export const contextSchemaVersion = 1 as const;
export type ContextSchemaVersion = typeof contextSchemaVersion;

export const requirementPriorities = ["critical", "high", "medium", "low"] as const;
export type RequirementPriority = (typeof requirementPriorities)[number];

/** Version of the provider-independent opportunity brief contract. */
export const opportunityBriefSchemaVersion = 1 as const;

/** Version of the provider-independent opportunity extraction proposal. */
export const opportunityExtractionSchemaVersion = 1 as const;

export const opportunityBriefStatuses = ["draft", "reviewed"] as const;

export const opportunityBriefSourceClassifications = [
  "job-posting",
  "social-announcement",
  "company-context",
  "candidate-instruction",
] as const;

export const opportunityBriefSourceStatuses = [
  "available",
  "inaccessible",
  "unsupported",
  "failed",
  "partial",
  "stale",
] as const;

export const opportunityBriefIssueCodes = [
  "inaccessible-source",
  "unsupported-source",
  "fetch-failure",
  "extraction-failure",
  "duplicate-source",
  "contradiction",
  "stale-source",
  "partial-fetch",
] as const;

export const opportunityExtractionContradictionFields = [
  "role",
  "employer",
  "responsibilities",
  "requirements",
  "priorities",
] as const;

export const opportunityBriefIssueStatuses = ["open", "acknowledged", "resolved"] as const;

export const opportunityBriefIssueSeverities = ["error", "warning"] as const;

/** Bounds keep persisted opportunity briefs predictable without limiting normal prose. */
export const opportunityBriefMaximumIdLength = 120 as const;
export const opportunityBriefMaximumTextLength = 2_000 as const;
export const opportunityBriefMaximumMessageLength = 400 as const;
export const opportunityBriefMaximumSourceCount = 128 as const;
export const opportunityBriefMaximumCollectionEntries = 256 as const;
export const opportunityBriefMaximumSourceIds = 64 as const;

export interface JobRequirement {
  readonly id: JobRequirementId;
  readonly text: string;
  readonly priority: RequirementPriority;
}

export interface JobRequirementInput {
  readonly id: string;
  readonly text: string;
  readonly priority: RequirementPriority;
}

export const readinessDimensions = [
  "relevance",
  "evidence",
  "accuracy",
  "differentiation",
  "clarity",
  "format",
  "credibility",
] as const;

export type ReadinessDimension = (typeof readinessDimensions)[number];

/** Version of the provider-independent independent-readiness report contract. */
export const independentReadinessReportSchemaVersion = 1 as const;

export const independentReadinessReportFindingOrigins = ["deterministic", "critic"] as const;

export const independentReadinessReportTargetKinds = [
  "artifact",
  "claim",
  "section",
  "requirement",
  "evidence",
  "rubric",
] as const;

export const independentReadinessReportInputAssessmentStatuses = [
  "complete",
  "incomplete",
] as const;

/** Version of the provider-independent author-adjudication plan contract. */
export const authorAdjudicationPlanSchemaVersion = 1 as const;

export const authorAdjudicationDispositions = ["accept", "reject", "nuance"] as const;

export const authorAdjudicationEffectRequirements = [
  "revision-required",
  "disagreement-preserved",
] as const;

export const adjudicatedRevisionEffectStatuses = [
  "verified",
  "overridden",
  "missing",
  "disagreement-preserved",
] as const;

/** Version of the provider-independent application-readiness stopping contract. */
export const applicationReadinessStoppingDecisionSchemaVersion = 1 as const;

/** The explicit agreement recorded for each readiness dimension. */
export const readinessDimensionAgreementStatuses = ["agreed", "disputed"] as const;

/** Reasons a bounded author–critic loop may stop. */
export const applicationReadinessStoppingDecisionStopReasons = [
  "application-ready",
  "stable-convergence",
  "max-rounds",
  "budget-exhausted",
  "cancelled",
  "continue",
] as const;
export type ApplicationReadinessStoppingDecisionStopReason =
  (typeof applicationReadinessStoppingDecisionStopReasons)[number];

export type ReadinessRubric = Readonly<Record<ReadinessDimension, number>>;

export const outputFormats = ["markdown", "plain-text", "json", "pdf", "docx"] as const;
export type OutputFormat = (typeof outputFormats)[number];

/** Version of the provider-independent rendering QA report contract. */
export const renderingQaReportSchemaVersion = 1 as const;

/** The only layout profiles accepted by the controlled renderer. */
export const renderingLayoutProfileIds = ["compact-one-page", "standard-two-page"] as const;
export type RenderingLayoutProfileId = (typeof renderingLayoutProfileIds)[number];

/** Signals recorded by an independent viewer when it extracts a rendering. */
export const renderingQaVisibleContentOrderSignals = ["preserved", "mismatch"] as const;

/** Finite content-free active-content signatures recognized by local QA. */
export const renderingQaActiveContentSignatures = [
  "docx-attached-template",
  "docx-embedded-object",
  "docx-external-link",
  "docx-macro-project",
  "html-event-handler",
  "html-iframe",
  "html-javascript-url",
  "html-script",
  "pdf-additional-action",
  "pdf-javascript",
  "pdf-launch-action",
  "pdf-open-action",
] as const;

/** Canonical, content-free rendering limitations. */
export const renderingQaLimitationCodes = [
  "deterministic-page-count-not-assessed",
  "independent-viewer-observation-not-run",
  "structured-images-unsupported",
  "structured-links-unsupported",
] as const;
export type RenderingQaLimitationCode = (typeof renderingQaLimitationCodes)[number];

export interface OutputConstraints {
  readonly format: OutputFormat;
  readonly maxWords?: number;
  readonly maxCharacters?: number;
  readonly maxLength?: number;
  readonly requiredSections: readonly string[];
  readonly tone?: string;
}

export interface OutputConstraintsInput {
  readonly format?: OutputFormat;
  readonly maxWords?: number;
  readonly maxCharacters?: number;
  readonly maxLength?: number;
  readonly requiredSections?: readonly string[];
  readonly tone?: string;
}

export interface EvidenceSource {
  readonly id: EvidenceSourceId;
  readonly path: string;
  readonly mediaType: string;
  readonly checksum: string;
  readonly profileId?: ProfileId;
}

export interface EvidenceSourceInput {
  readonly id: string;
  readonly path: string;
  readonly mediaType: string;
  readonly checksum: string;
  readonly profileId?: string;
}

export interface ScoredEvidenceChunk {
  readonly id: string;
  readonly workspaceId: string;
  readonly sourceId: string;
  readonly ordinal: number;
  readonly lineStart: number;
  readonly lineEnd: number;
  readonly checksum: string;
  readonly text: string;
  readonly rank: number;
}

export interface RetrievalOptions {
  readonly workspaceId?: string;
  readonly profileId?: string;
  readonly limit?: number;
  readonly minScore?: number;
}

export interface RetrievalPort {
  readonly queryEvidence: (
    query: string,
    options?: RetrievalOptions,
  ) => Promise<readonly ScoredEvidenceChunk[]>;
}

export type AgentRole = "author" | "critic";
export type ModelCompany = "anthropic" | "openai" | (string & {});

/**
 * The longest accepted independence-override rationale.
 *
 * Long enough for a paragraph explaining why a shared lineage is acceptable,
 * short enough that the value stays a note rather than a document.
 */
export const maximumIndependenceOverrideRationaleLength = 500;

/**
 * What independence was claimed for a run, and whether the claim held.
 *
 * Recorded on the context snapshot rather than recomputed by readers: the
 * selections can be edited after a run, and an audit needs what was true when
 * the run was configured.
 */
export interface IndependentReviewRecord {
  readonly authorLineage: string;
  readonly criticLineage: string;
  readonly lineagesDistinct: boolean;
  /** Whether independent review was demanded for this run. */
  readonly required: boolean;
  /** Present only when a shared lineage was actually overridden. */
  readonly overrideRationale?: string;
}

export interface ModelConfiguration {
  readonly author: ModelSelection;
  readonly critic: ModelSelection;
  /**
   * Historic field name for "require independent review".
   *
   * Kept because it is persisted in every existing context snapshot; the
   * property it now gates is lineage distinctness, not company distinctness.
   */
  readonly requireProviderDiversity: boolean;
  /**
   * Absent on snapshots written before independence became a recorded property.
   */
  readonly independentReview?: IndependentReviewRecord;
}

export interface ModelConfigurationInput {
  readonly author?: ModelSelectionInput;
  readonly critic?: ModelSelectionInput;
  readonly requireProviderDiversity?: boolean;
  /**
   * Why a shared author and critic lineage is acceptable for this run.
   *
   * Supplying one is the only way past the independence gate; it is recorded
   * with the run so a reader of the artifact can judge the choice.
   */
  readonly independenceOverrideRationale?: string;
  /**
   * Accepted so a canonical snapshot re-validates as its own input.
   *
   * A snapshot that once passed the gate carries its override in the record
   * rather than in the raw field, and must not be refused on the way back in.
   */
  readonly independentReview?: IndependentReviewRecord;
}

/**
 * The exact reviewed opportunity brief version bound to a run.
 *
 * The reference carries identity and integrity metadata only. The brief's
 * raw sources and provenance remain local to the opportunity store and are
 * never part of a context snapshot.
 */
export interface OpportunityBriefReference {
  readonly briefId: string;
  readonly version: number;
  readonly checksum: string;
}

export interface OpportunityBriefReferenceInput {
  readonly briefId: string;
  readonly version: number;
  readonly checksum: string;
}

/**
 * The exact reviewed canonical candidate-profile version bound to a run
 * context.
 *
 * The reference carries identity and integrity metadata only. Profile facts,
 * issues, and the local knowledge-selection snapshot remain local to their
 * own stores and are not copied into a context reference.
 */
export interface CanonicalCandidateProfileReference {
  readonly profileId: string;
  readonly version: number;
  readonly checksum: string;
}

export interface CanonicalCandidateProfileReferenceInput {
  readonly profileId: string;
  readonly version: number;
  readonly checksum: string;
}

export interface ContextSnapshot {
  readonly schemaVersion: ContextSchemaVersion;
  readonly id: ContextSnapshotId;
  readonly workspaceId: WorkspaceId;
  readonly createdAt: string;
  readonly jobDescription: string;
  readonly requirements: readonly JobRequirement[];
  readonly candidateInstructions: string;
  readonly language: string;
  readonly outputConstraints: OutputConstraints;
  readonly truthfulnessPolicy: string;
  /** Explicit candidate-approved authoring policy, separate from claim evidence. */
  readonly writingPolicy?: WritingPolicy;
  readonly readinessRubric: ReadinessRubric;
  readonly evidenceManifest: readonly EvidenceSource[];
  readonly modelConfiguration: ModelConfiguration;
  /** Optional immutable evidence of the CKBs selected for this run. */
  readonly candidateKnowledgeSelection?: CandidateKnowledgeSelectionSnapshot;
  /** Optional exact reviewed opportunity brief version bound to this run. */
  readonly opportunityBriefReference?: OpportunityBriefReference;
  /** Optional exact reviewed canonical candidate-profile version bound to this run. */
  readonly candidateProfileReference?: CanonicalCandidateProfileReference;
  /** The requirements the relevance score counts; absent counts every requirement (#1835). */
  readonly scoredRequirementIds?: readonly string[];
  readonly profileId?: ProfileId;
}

/** Version of the structured writing-policy contract. */
export const writingPolicySchemaVersion = 1 as const;
export type WritingPolicySchemaVersion = typeof writingPolicySchemaVersion;

export const maximumWritingPolicyRules = 64;
export const writingPolicyRuleIdPattern = /^writing-policy-[a-f0-9]{24}$/u;
export const maximumWritingPolicyTermLength = 200;
export const maximumWritingPolicyCharactersLength = 32;
export const writingPolicyTones = ["professional", "warm", "direct", "conversational"] as const;
export type WritingPolicyTone = (typeof writingPolicyTones)[number];
export const writingPolicyVerbosityLevels = ["concise", "balanced", "detailed"] as const;
export type WritingPolicyVerbosity = (typeof writingPolicyVerbosityLevels)[number];

/** Page-count targets understood by the controlled rendering profiles. */
export const writingPolicyPageTargets = ["one-page", "two-page"] as const;
export type WritingPolicyPageTarget = (typeof writingPolicyPageTargets)[number];

/** Maximum number of entries in each bounded writing-policy preference list. */
export const maximumWritingPolicyPreferenceListEntries = 16;
/** Maximum number of Unicode characters accepted for one named preference. */
export const maximumWritingPolicyPreferenceNameLength = 120;

/**
 * The deterministic section-order check has no provider-generated rule id. Its
 * opaque identity is stable across runs and intentionally reveals no policy or
 * artifact content. The digest is SHA-256("section-order") truncated to the
 * same 24 hexadecimal characters used by compiler-generated policy rules.
 */
export const writingPolicySectionOrderRuleId = "writing-policy-4adab6e59968bb47b65c7c0f";

/**
 * Conservative, human-visible phrases for the application compiler to turn
 * into ordinary forbidden-term rules. This finite list deliberately contains
 * generic résumé clichés rather than a hidden detector, score, or model call.
 */
export const defaultAntiFormulaicTerms = Object.freeze([
  "results-driven",
  "dynamic professional",
  "think outside the box",
  "rockstar",
  "ninja",
  "game changer",
] as const);
/**
 * Conservative BCP-47-shaped syntax for spelling preferences. This is not a
 * locale registry or spell-checking claim; it only bounds and normalizes the
 * syntax accepted at the policy boundary.
 */
export const writingPolicySpellingLocalePattern =
  /^[A-Za-z]{2,8}(?:-[A-Za-z]{4})?(?:-(?:[A-Za-z]{2}|[0-9]{3}))?$/u;
export const maximumWritingPolicySpellingLocaleLength = 16;
export interface WritingPolicyForbiddenTermRule {
  readonly id: string;
  readonly kind: "forbidden-term";
  readonly term: string;
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
}

export interface WritingPolicyForbiddenCharactersRule {
  readonly id: string;
  readonly kind: "forbidden-characters";
  readonly characters: string;
}

export type WritingPolicyRule =
  | WritingPolicyForbiddenTermRule
  | WritingPolicyForbiddenCharactersRule;

export interface WritingPolicyIdentity {
  readonly version: string;
  readonly checksum: string;
}

export interface WorkspaceWritingPolicyLineage {
  readonly kind: "workspace";
}

export interface OpportunityWritingPolicyLineage {
  readonly kind: "opportunity-override";
  /** Immutable workspace policy identity from which the override was derived. */
  readonly base: WritingPolicyIdentity;
  /** Exact identity of the explicit opportunity override. */
  readonly override: WritingPolicyIdentity;
}

export type WritingPolicyLineage = WorkspaceWritingPolicyLineage | OpportunityWritingPolicyLineage;

export interface WritingPolicyPreferences {
  readonly tone?: WritingPolicyTone;
  readonly spellingLocale?: string;
  readonly verbosity?: WritingPolicyVerbosity;
  readonly pageTarget?: WritingPolicyPageTarget;
  /** Ordered display headings or semantic section kinds. */
  readonly sectionOrder?: readonly string[];
  /** Candidate-approved areas to emphasize; advisory only. */
  readonly emphasisAreas?: readonly string[];
}

export interface WritingPolicy {
  /** Optional on legacy snapshots; normalized to 1 for new snapshots. */
  readonly schemaVersion?: WritingPolicySchemaVersion;
  /** Exact policy text applied to this run. */
  readonly content: string;
  /** SHA-256 of `content`, recorded for audit and change detection. */
  readonly checksum: string;
  /** Stable human-visible version derived from the checksum. */
  readonly version: string;
  /** Optional structured rules; absent on legacy snapshots. */
  readonly rules?: readonly WritingPolicyRule[];
  /** Optional advisory style preferences; absent on legacy snapshots. */
  readonly preferences?: WritingPolicyPreferences;
  /** Source lineage; legacy snapshots may omit it. */
  readonly lineage?: WritingPolicyLineage;
}

export interface ContextSnapshotInput {
  readonly schemaVersion?: number;
  readonly id: string;
  readonly workspaceId: string;
  readonly createdAt: string;
  readonly jobDescription: string;
  readonly requirements: readonly JobRequirementInput[];
  readonly candidateInstructions?: string;
  readonly language: string;
  readonly outputConstraints?: OutputConstraintsInput;
  readonly truthfulnessPolicy?: string;
  readonly writingPolicy?: WritingPolicy;
  readonly readinessRubric: ReadinessRubric;
  readonly evidenceManifest: readonly EvidenceSourceInput[];
  readonly modelConfiguration: ModelConfigurationInput;
  readonly candidateKnowledgeSelection?: CandidateKnowledgeSelectionSnapshotInput;
  /** Optional exact reviewed opportunity brief version to bind to this run. */
  readonly opportunityBriefReference?: OpportunityBriefReferenceInput;
  /** Optional exact reviewed canonical candidate-profile version to bind to this run. */
  readonly candidateProfileReference?: CanonicalCandidateProfileReferenceInput;
  readonly scoredRequirementIds?: readonly string[];
  readonly profileId?: string;
}

export type SemanticValidationCode =
  | "invalid-input"
  | "missing-required-input"
  | "invalid-value"
  | "provider-diversity-required";

export interface SemanticValidationIssue {
  readonly code: SemanticValidationCode;
  readonly field: string;
  readonly message: string;
}

export interface SemanticValidationResult {
  readonly valid: boolean;
  readonly issues: readonly SemanticValidationIssue[];
}

export class SemanticValidationError extends Error {
  readonly issues: readonly SemanticValidationIssue[];

  constructor(issues: readonly SemanticValidationIssue[]) {
    super(issues.map((issue) => `${issue.field}: ${issue.message}`).join(" "));
    this.name = "SemanticValidationError";
    this.issues = issues;
  }
}

type SelectionIssue = (field: string, message: string) => void;

/** A selected source must be managed, current and not retired, with one kind of origin. */
function checkSelectionLifecycleRevision(
  revision: CandidateKnowledgeSelectionLifecycleRevisionInput,
  field: string,
  issue: SelectionIssue,
): void {
  if (revision.knowledgeBaseState !== "active" || revision.knowledgeBaseArchivedAt !== null) {
    issue(field, "selected lifecycle evidence requires an active knowledge base.");
  }
  if (!revision.managed) {
    issue(`${field}.managed`, "selected lifecycle evidence requires a managed latest version.");
  }
  if (revision.originBoundAt !== null && revision.provenanceFetchedAt !== null) {
    issue(field, "must not contain both file-origin and URL-provenance evidence.");
  }
  if (
    revision.managed &&
    revision.originBoundAt === null &&
    revision.provenanceFetchedAt === null
  ) {
    issue(field, "managed lifecycle evidence requires an origin or URL provenance timestamp.");
  }
  const { observation } = revision;
  if (observation !== null) {
    if (observation.status !== "current" || observation.stale) {
      issue(
        `${field}.observation`,
        "selected lifecycle evidence requires a current, non-stale observation.",
      );
    }
    if ((observation.lastRefreshedVersionId === null) !== (observation.lastRefreshedAt === null)) {
      issue(`${field}.observation`, "last-refreshed version and timestamp must be paired.");
    }
    if (
      observation.lastRefreshedAt !== null &&
      Date.parse(observation.lastRefreshedAt) > Date.parse(observation.checkedAt)
    ) {
      issue(`${field}.observation`, "last-refreshed timestamp must not follow checkedAt.");
    }
  }
  if (revision.retirement !== null) {
    issue(`${field}.retirement`, "selected lifecycle evidence must not be retired.");
  }
  if (
    revision.directory !== null &&
    (revision.originBoundAt === null || revision.provenanceFetchedAt !== null)
  ) {
    issue(`${field}.directory`, "directory evidence requires a file origin binding.");
  }
}

function selectionRuleIssues(
  snapshot: CandidateKnowledgeSelectionSnapshotInput,
): readonly SemanticValidationIssue[] {
  const issues: SemanticValidationIssue[] = [];
  const issue: SelectionIssue = (field, message) =>
    addIssue(issues, "invalid-value", field, message);
  if (snapshot.entries.length === 0) {
    issue("candidateKnowledgeSelection.entries", "at least one knowledge-base entry is required.");
  }
  const knowledgeBases = new Set<string>();
  for (const [entryIndex, entry] of snapshot.entries.entries()) {
    const field = `candidateKnowledgeSelection.entries[${entryIndex}]`;
    const key = `${entry.storeId}\u0000${entry.knowledgeBaseId}`;
    if (knowledgeBases.has(key)) {
      issue(field, "store and knowledge-base selections must be unique.");
    }
    knowledgeBases.add(key);
    if (entry.sources.length === 0) {
      issue(`${field}.sources`, "at least one lifecycle-ready source is required.");
    }
    const sourceIds = new Set<string>();
    for (const [sourceIndex, source] of entry.sources.entries()) {
      const sourceField = `${field}.sources[${sourceIndex}]`;
      if (sourceIds.has(source.sourceId)) {
        issue(`${sourceField}.sourceId`, "source ids must be unique.");
      }
      sourceIds.add(source.sourceId);
      checkSelectionLifecycleRevision(
        source.lifecycleRevision,
        `${sourceField}.lifecycleRevision`,
        issue,
      );
      if (source.lifecycleRevision.versionId !== source.versionId) {
        issue(`${sourceField}.versionId`, "must match lifecycleRevision.versionId.");
      }
    }
  }
  return issues;
}

function validateUniqueIds(
  items: readonly { readonly id: string }[],
  field: string,
  message: string,
  issues: SemanticValidationIssue[],
): void {
  const seen = new Set<string>();
  for (const [index, item] of items.entries()) {
    const id = item.id.trim();
    if (seen.has(id)) addIssue(issues, "invalid-value", `${field}[${index}].id`, message);
    seen.add(id);
  }
}

function validateModelConfiguration(
  input: ContextSnapshotInput,
  issues: SemanticValidationIssue[],
): void {
  const configuration = input.modelConfiguration;
  if (!isRecord(configuration)) {
    addIssue(
      issues,
      "missing-required-input",
      "modelConfiguration",
      "author and critic model configuration is required before a provider call.",
    );
    return;
  }

  const reportSelectionIssue = (
    code: "missing-required-input" | "invalid-value",
    field: string,
    message: string,
  ): void => addIssue(issues, code, field, message);
  const hasAuthor = validateModelSelection(
    configuration.author,
    "author",
    "modelConfiguration.author",
    reportSelectionIssue,
  );
  const hasCritic = validateModelSelection(
    configuration.critic,
    "critic",
    "modelConfiguration.critic",
    reportSelectionIssue,
  );
  const requireDiversity = configuration.requireProviderDiversity ?? true;
  if (typeof requireDiversity !== "boolean") {
    addIssue(
      issues,
      "invalid-value",
      "modelConfiguration.requireProviderDiversity",
      "must be a boolean.",
    );
  }

  const rationaleInput = configuration.independenceOverrideRationale;
  const rationaleProblem = independenceOverrideRationaleProblem(rationaleInput);
  if (rationaleProblem !== undefined) {
    addIssue(
      issues,
      "invalid-value",
      "modelConfiguration.independenceOverrideRationale",
      rationaleProblem,
    );
  }
  const recordedRationale = recordedOverrideRationale(configuration);

  if (requireDiversity !== true || !hasAuthor || !hasCritic) return;
  const author = configuration.author as ModelSelectionInput;
  const critic = configuration.critic as ModelSelectionInput;
  if (!isNonEmptyString(author.company) || !isNonEmptyString(critic.company)) return;
  if (!isNonEmptyString(author.modelId) || !isNonEmptyString(critic.modelId)) return;
  if (deriveModelLineage(author) !== deriveModelLineage(critic)) return;
  if (rationaleProblem === undefined && isNonEmptyString(rationaleInput)) return;
  if (recordedRationale !== undefined) return;
  addIssue(issues, "provider-diversity-required", "modelConfiguration", sharedLineageMessage);
}

/** Normalize the conservative locale syntax without consulting a registry. */
export function normalizeWritingPolicySpellingLocale(value: string): string {
  return value
    .trim()
    .split("-")
    .map((part, index) => {
      if (index === 0) return part.toLowerCase();
      if (part.length === 4) {
        return `${part[0]?.toUpperCase() ?? ""}${part.slice(1).toLowerCase()}`;
      }
      if (part.length === 2) return part.toUpperCase();
      return part;
    })
    .join("-");
}

const requiredContextFields = {
  id: "a caller-provided context snapshot id is required.",
  workspaceId: "a workspace id is required.",
  jobDescription: "a non-empty job description is required.",
  language: "a non-empty output language is required.",
} as const;

/**
 * Checks that a run's context is complete and its parts agree. The shape of each field is the
 * schemas' to check, where the workspace's settings and records are read.
 */
export function validateContextSnapshotInput(
  input: ContextSnapshotInput,
): SemanticValidationResult {
  const issues: SemanticValidationIssue[] = [];
  for (const [field, message] of Object.entries(requiredContextFields)) {
    if (!isNonEmptyString(input[field as keyof typeof requiredContextFields])) {
      addIssue(issues, "missing-required-input", field, message);
    }
  }
  if (!isIsoTimestamp(input.createdAt)) {
    addIssue(issues, "invalid-value", "createdAt", "a valid creation timestamp is required.");
  }
  if (input.requirements.length === 0) {
    addIssue(
      issues,
      "missing-required-input",
      "requirements",
      "at least one normalized job requirement is required.",
    );
  }
  validateUniqueIds(input.requirements, "requirements", "requirement ids must be unique.", issues);
  if (input.evidenceManifest.length === 0) {
    addIssue(
      issues,
      "missing-required-input",
      "evidenceManifest",
      "at least one evidence source is required.",
    );
  }
  validateUniqueIds(
    input.evidenceManifest,
    "evidenceManifest",
    "evidence source ids must be unique.",
    issues,
  );
  validateModelConfiguration(input, issues);
  if (input.candidateKnowledgeSelection !== undefined) {
    issues.push(...selectionRuleIssues(input.candidateKnowledgeSelection));
  }
  return { valid: issues.length === 0, issues };
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Applies the rules a selection of evidence must meet and puts it in canonical order. The shape of
 * each field is the selection schema's to check.
 */
export function createCandidateKnowledgeSelectionSnapshot(
  input: CandidateKnowledgeSelectionSnapshotInput,
): CandidateKnowledgeSelectionSnapshot {
  const issues = selectionRuleIssues(input);
  if (issues.length > 0) throw new SemanticValidationError(issues);
  return cloneAndFreeze({
    schemaVersion: candidateKnowledgeSelectionSnapshotSchemaVersion,
    capturedAt: input.capturedAt,
    entries: input.entries
      .map((entry) => ({
        ...entry,
        sources: [...entry.sources].sort((left, right) =>
          compareStrings(left.sourceId, right.sourceId),
        ),
      }))
      .sort(
        (left, right) =>
          compareStrings(left.storeId, right.storeId) ||
          compareStrings(left.knowledgeBaseId, right.knowledgeBaseId),
      ),
  } as unknown as CandidateKnowledgeSelectionSnapshot);
}

function normalizeRequirement(requirement: JobRequirementInput): JobRequirement {
  return {
    id: requirement.id.trim() as JobRequirementId,
    text: requirement.text.trim(),
    priority: requirement.priority,
  };
}

function normalizeEvidenceSource(source: EvidenceSourceInput): EvidenceSource {
  return {
    id: source.id.trim() as EvidenceSourceId,
    path: source.path.trim(),
    mediaType: source.mediaType.trim(),
    checksum: source.checksum,
    ...(source.profileId ? { profileId: source.profileId.trim() as ProfileId } : {}),
  };
}

function normalizeModelConfiguration(configuration: ModelConfigurationInput): ModelConfiguration {
  const author = normalizeModelSelection(configuration.author as ModelSelectionInput);
  const critic = normalizeModelSelection(configuration.critic as ModelSelectionInput);
  const required = configuration.requireProviderDiversity ?? true;
  const rationale =
    configuration.independenceOverrideRationale ??
    recordedOverrideRationale(configuration as unknown as Record<string, unknown>);
  return {
    author,
    critic,
    requireProviderDiversity: required,
    independentReview: describeIndependentReview(author, critic, {
      required,
      ...(rationale === undefined ? {} : { overrideRationale: rationale }),
    }),
  };
}

/** The fields a lineage can be read or derived from, declared or persisted. */
export interface ModelLineageSource {
  readonly company?: string | undefined;
  readonly modelId?: string | undefined;
  readonly lineage?: string | undefined;
}

/**
 * Region segments a cloud route can prefix onto a model id.
 *
 * A cross-region inference profile says where a request is served, which is
 * routing and not weights: `us.anthropic.claude-...` and
 * `eu.anthropic.claude-...` are one model reached twice.
 */
const cloudRouteRegions: ReadonlySet<string> = new Set(["us", "us-gov", "eu", "apac", "global"]);

/**
 * Vendor segments a marketplace route can qualify a model id with.
 *
 * These are the namespaces a reseller uses to say whose weights it serves, as
 * in `anthropic.claude-...` or `meta.llama3-...`. Recovering the vendor is what
 * lets a resold route meet the direct one: the reseller's company string
 * (`bedrock`) records who bills for the call, not who trained the model.
 *
 * A name that does not belong here can only affect a model id literally shaped
 * `name.rest`, and the result is always recoverable by declaring a lineage.
 */
const cloudRouteVendors: ReadonlySet<string> = new Set([
  "ai21",
  "amazon",
  "anthropic",
  "cohere",
  "deepseek",
  "google",
  "meta",
  "mistral",
  "openai",
  "qwen",
]);

/** A model id with recognized provider-route decoration removed. */
export interface CanonicalModelId {
  /** The vendor the route named, when it named one. */
  readonly vendor?: string;
  /** What remains of the id once recognized decoration is stripped. */
  readonly baseModelId: string;
}

/** Whether a stripped remainder is still a model id rather than a fragment. */
function keepsAModelName(rest: string): boolean {
  return /[a-z]/u.test(rest);
}

/**
 * Recover the base model id a provider route decorates.
 *
 * Route decoration is everything a host adds to say how it serves a model
 * rather than which model it is: a region segment, a vendor segment, a
 * deployment version, a dated snapshot, a moving `latest` pointer. Stripping it
 * is what makes `claude-sonnet-4-5`, `claude-sonnet-4-5-20250929`, and
 * `us.anthropic.claude-sonnet-4-5-20250929-v1:0` one lineage.
 *
 * Every rule is anchored on a literal shape, never on a guess about what a
 * family name means, because over-merging is the worse failure here: it refuses
 * a legitimate pairing. Nothing that distinguishes family, size, or major
 * version is ever stripped, so `claude-opus-5` and `claude-sonnet-4-5` stay
 * apart, as do `llama-3-8b` and `llama-4-70b`.
 */
export function canonicalizeModelId(modelId: string): CanonicalModelId {
  const normalized = normalizeLineageLabel(modelId);
  if (normalized === "") return { baseModelId: "" };

  // Route prefix. Segments are consumed left to right and only when they are
  // recognized, so an id whose dots are version punctuation — `gpt-4.1`,
  // `llama-3.1-8b` — keeps every segment it has.
  const segments = normalized.split(".");
  let index = 0;
  let vendor: string | undefined;
  const segmentAt = (position: number): string =>
    segments.length - position >= 2 ? (segments[position] ?? "") : "";
  if (cloudRouteRegions.has(segmentAt(index))) {
    index += 1;
  }
  const vendorSegment = segmentAt(index);
  if (cloudRouteVendors.has(vendorSegment)) {
    vendor = vendorSegment;
    index += 1;
  }
  // Dots that were not route segments are left alone. `gpt-5.6-luna` and
  // `llama3.2` spell a version with a dot, and rewriting that punctuation would
  // change the recorded lineage of ids that carry no route decoration at all.
  let rest = segments.slice(index).join(".");

  // Suffix decoration, innermost last. The loop reruns because a real id can
  // carry several layers at once, as in `...-20250929-v1:0`.
  for (;;) {
    // A deployment version tag such as `:0`, or a context variant such as
    // `:200k`. Both name a way of serving one set of weights.
    const withoutVersionTag = rest.replace(/:[a-z0-9]+$/u, "");
    if (withoutVersionTag !== rest && withoutVersionTag !== "") {
      rest = withoutVersionTag;
      continue;
    }
    // A marketplace revision such as `-v1`. Guarded on the remainder still
    // carrying a digit, so the `-v2` in `claude-v2` — which is the model's own
    // version, not the route's — survives.
    const withoutRevision = rest.replace(/-v\d+$/u, "");
    if (withoutRevision !== rest && /\d/u.test(withoutRevision)) {
      rest = withoutRevision;
      continue;
    }
    // A dated snapshot, compact (`-20250929`) or dashed (`-2024-08-06`). Both
    // are pinned releases of the id that precedes them.
    const withoutDate = rest
      .replace(/-(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/u, "")
      .replace(/-(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/u, "");
    if (withoutDate !== rest && keepsAModelName(withoutDate)) {
      rest = withoutDate;
      continue;
    }
    // A moving pointer. `-latest` names whichever snapshot is current, so it
    // belongs with the snapshots rather than beside them.
    const withoutPointer = rest.replace(/-latest$/u, "");
    if (withoutPointer !== rest && keepsAModelName(withoutPointer)) {
      rest = withoutPointer;
      continue;
    }
    break;
  }

  return { ...(vendor === undefined ? {} : { vendor }), baseModelId: rest };
}

/**
 * Model ids whose lineage the id itself cannot reveal.
 *
 * Keyed on the normalized model id and valued with the lineage it resolves to,
 * whatever company serves it: an alias identifies weights, and who bills for
 * the call does not change them. Route decoration needs no entry here —
 * `canonicalizeModelId` recovers it — so this table is only for names that
 * share no visible structure with the model they serve.
 *
 * The bar for an entry is evidence, not plausibility. A wrong entry refuses a
 * legitimate pairing, and mappings between vendor ids and base weights go stale
 * quickly, so an entry is added only with a comment saying what it is based on.
 *
 * The table is empty. That is a statement about the evidence available here,
 * not about the world: **an absent entry is not evidence that two models are
 * independent**, only that this table cannot say. Two hosts serving one base
 * model under unrelated names still pass the gate, which is why the lineage
 * claim is recorded at the approval boundary rather than trusted.
 */
const curatedModelLineages: ReadonlyMap<string, string> = new Map<string, string>([]);

/**
 * The curated lineage for a model id, or undefined when the table has none.
 *
 * Undefined means unknown, never independent; see `curatedModelLineages`.
 */
export function curatedModelLineage(modelId: string): string | undefined {
  return curatedModelLineages.get(normalizeLineageLabel(modelId));
}

/**
 * The lineage a selection claims, declared or derived.
 *
 * Precedence is declared, then curated, then derived. A declared lineage always
 * wins, so a curated answer an operator disagrees with is recoverable by
 * declaring one; the derived form is the fallback for everything unrecognized.
 *
 * The derived form is `<company>:<modelId>`, which is what keeps existing
 * workspaces working without migration: `anthropic` and `openai` selections
 * still differ, and `claude-opus-5` differs from `claude-haiku-4-5`. The
 * curated layer rewrites either half of that form when the id says so — a route
 * that names its vendor replaces the company, because `bedrock` describes the
 * bill and `anthropic` describes the weights — and leaves both halves alone for
 * an id it does not recognize.
 *
 * This is the only place a lineage is computed. A lineage is a claim, never a
 * measurement: nothing here can tell whether two labels denote the same
 * weights, which is why the claim is recorded rather than trusted. The curated
 * layer narrows the gap between the claim and the weights; it does not close
 * it, and two models it cannot relate are not thereby independent.
 */
export function deriveModelLineage(selection: ModelLineageSource): string {
  const declared = selection.lineage;
  if (typeof declared === "string" && declared.trim() !== "") {
    return normalizeLineageLabel(declared);
  }
  const modelId = normalizeLineageLabel(selection.modelId ?? "");
  const curated = curatedModelLineage(modelId);
  if (curated !== undefined) return curated;
  const { vendor, baseModelId } = canonicalizeModelId(modelId);
  return `${vendor ?? normalizeLineageLabel(selection.company ?? "")}:${baseModelId}`;
}

const sharedLineageMessage =
  "author and critic must use different model lineages; record an independence override rationale to proceed with one lineage.";

function independenceOverrideRationaleProblem(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  // No branch echoes the value: it is user prose that travels into logs and UI.
  if (typeof value !== "string" || value.trim() === "") {
    return "must be a non-empty rationale when provided.";
  }
  if (value.trim().length > maximumIndependenceOverrideRationaleLength) {
    return `must be at most ${maximumIndependenceOverrideRationaleLength} characters.`;
  }
  return undefined;
}

/**
 * Normalize a rationale for persistence, or throw when it is unusable.
 */
export function normalizeIndependenceOverrideRationale(value: string): string {
  const problem = independenceOverrideRationaleProblem(value);
  if (problem !== undefined) {
    throw new SemanticValidationError([
      {
        code: "invalid-value",
        field: "modelConfiguration.independenceOverrideRationale",
        message: problem,
      },
    ]);
  }
  return value.trim();
}

/**
 * The override a configuration already carries in its recorded independence.
 *
 * Undefined when there is none, or when the recorded value is unusable, so a
 * malformed record can never widen the gate.
 */
function recordedOverrideRationale(configuration: Record<string, unknown>): string | undefined {
  const record = configuration.independentReview;
  if (!isRecord(record)) return undefined;
  const rationale = record.overrideRationale;
  if (independenceOverrideRationaleProblem(rationale) !== undefined) return undefined;
  return typeof rationale === "string" ? rationale.trim() : undefined;
}

export interface IndependentReviewOptions {
  readonly required?: boolean;
  readonly overrideRationale?: string;
}

/** Whether the critic descends from different weights than the author. */
export function hasIndependentReview(author: ModelSelection, critic: ModelSelection): boolean {
  return deriveModelLineage(author) !== deriveModelLineage(critic);
}

/**
 * What to record about independence for a given pairing.
 *
 * `overrideRationale` is present only when an override was load-bearing, so a
 * reader never sees a rationale implying a block that never happened.
 */
export function describeIndependentReview(
  author: ModelSelection,
  critic: ModelSelection,
  options: IndependentReviewOptions = {},
): IndependentReviewRecord {
  const required = options.required ?? true;
  const authorLineage = deriveModelLineage(author);
  const criticLineage = deriveModelLineage(critic);
  const lineagesDistinct = authorLineage !== criticLineage;
  const overridden = required && !lineagesDistinct && options.overrideRationale !== undefined;
  return {
    authorLineage,
    criticLineage,
    lineagesDistinct,
    required,
    ...(overridden
      ? {
          overrideRationale: normalizeIndependenceOverrideRationale(
            options.overrideRationale as string,
          ),
        }
      : {}),
  };
}

export function assertIndependentReview(
  author: ModelSelection,
  critic: ModelSelection,
  options: IndependentReviewOptions = {},
): void {
  const required = options.required ?? true;
  if (!required || hasIndependentReview(author, critic)) return;
  if (options.overrideRationale !== undefined) {
    // Throws when the rationale is unusable, so an unusable one never counts
    // as an override.
    normalizeIndependenceOverrideRationale(options.overrideRationale);
    return;
  }
  throw new SemanticValidationError([
    {
      code: "provider-diversity-required",
      field: "modelConfiguration",
      message: sharedLineageMessage,
    },
  ]);
}

export function createContextSnapshot(input: ContextSnapshotInput): ContextSnapshot {
  const validation = validateContextSnapshotInput(input);
  if (!validation.valid) {
    throw new SemanticValidationError(validation.issues);
  }

  const outputConstraints = input.outputConstraints ?? {};
  const snapshot: ContextSnapshot = {
    schemaVersion: contextSchemaVersion,
    id: input.id.trim() as ContextSnapshotId,
    workspaceId: input.workspaceId.trim() as WorkspaceId,
    createdAt: input.createdAt.trim(),
    jobDescription: input.jobDescription.trim(),
    requirements: input.requirements.map(normalizeRequirement),
    candidateInstructions: (input.candidateInstructions ?? "").trim(),
    language: input.language.trim(),
    outputConstraints: {
      format: outputConstraints.format ?? "markdown",
      ...(outputConstraints.maxWords === undefined ? {} : { maxWords: outputConstraints.maxWords }),
      ...(outputConstraints.maxCharacters === undefined
        ? {}
        : { maxCharacters: outputConstraints.maxCharacters }),
      ...(outputConstraints.maxLength === undefined
        ? {}
        : { maxLength: outputConstraints.maxLength }),
      requiredSections: (outputConstraints.requiredSections ?? []).map((section) => section.trim()),
      ...(outputConstraints.tone === undefined ? {} : { tone: outputConstraints.tone.trim() }),
    },
    truthfulnessPolicy: (input.truthfulnessPolicy ?? "Do not add unsupported claims.").trim(),
    ...(input.writingPolicy === undefined
      ? {}
      : {
          writingPolicy: {
            ...input.writingPolicy,
            schemaVersion: writingPolicySchemaVersion,
            lineage: input.writingPolicy.lineage ?? { kind: "workspace" },
          },
        }),
    readinessRubric: input.readinessRubric,
    evidenceManifest: input.evidenceManifest.map(normalizeEvidenceSource),
    modelConfiguration: normalizeModelConfiguration(input.modelConfiguration),
    ...(input.candidateKnowledgeSelection === undefined
      ? {}
      : {
          candidateKnowledgeSelection: createCandidateKnowledgeSelectionSnapshot(
            input.candidateKnowledgeSelection,
          ),
        }),
    ...contextSnapshotReferences(input),
    ...(input.profileId ? { profileId: input.profileId.trim() as ProfileId } : {}),
  };

  return cloneAndFreeze(snapshot);
}
