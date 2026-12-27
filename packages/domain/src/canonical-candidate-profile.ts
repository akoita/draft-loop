// Owns memory kind `candidate-facts`: see packages/domain/src/memory-model.ts and docs/architecture/memory.md.
import type { CandidateEvidenceKind } from "./candidate-evidence-kind.js";
import {
  type CandidateKnowledgeBaseId,
  type CandidateKnowledgeSelectionSnapshot,
  type CandidateKnowledgeSelectionSnapshotInput,
  type CandidateKnowledgeSourceId,
  type CandidateKnowledgeSourceVersionId,
  type CandidateKnowledgeStoreId,
  type CanonicalCandidateProfileId,
  SemanticValidationError,
  type SemanticValidationIssue,
} from "./index.js";
import { addIssue, cloneAndFreeze } from "./semantic-validation-helpers.js";
import type { SourceSensitivityTier } from "./source-sensitivity.js";

/** Version of the provider-independent canonical candidate profile contract. */
export const canonicalCandidateProfileSchemaVersion = 1 as const;
export type CanonicalCandidateProfileSchemaVersion = typeof canonicalCandidateProfileSchemaVersion;

/** Version of the provider-facing canonical candidate profile extraction proposal. */
export const canonicalCandidateProfileExtractionSchemaVersion = 1 as const;

export const canonicalCandidateProfileStatuses = ["draft", "reviewed"] as const;
export type CanonicalCandidateProfileStatus = (typeof canonicalCandidateProfileStatuses)[number];

/**
 * The profile deliberately uses one bounded fact shape rather than a rigid CV
 * document. New facts remain auditable because their category, field, value,
 * and exact source-version references are persisted together.
 */
export const canonicalCandidateProfileFactCategories = [
  "identity",
  "contact",
  "role",
  "employer",
  "date",
  /** An employment's pay or why it ended: interview-only unless the person says otherwise. */
  "employment-detail",
  "achievement",
  "project",
  "skill",
  "certification",
  "education",
  "language",
  "approved-link",
] as const;
export type CanonicalCandidateProfileFactCategory =
  (typeof canonicalCandidateProfileFactCategories)[number];

/**
 * Categories most career evidence never states, so a profile without them is not missing
 * anything and gets no omission issue (#2722).
 */
export const optionalCanonicalCandidateProfileFactCategories: ReadonlySet<CanonicalCandidateProfileFactCategory> =
  new Set(["employment-detail"]);

/** Exact, path-free origins allowed for a canonical profile fact. */
export const canonicalCandidateProfileProvenanceKinds = [
  "candidate-provided",
  "public-corroboration",
] as const;
export type CanonicalCandidateProfileProvenanceKind =
  (typeof canonicalCandidateProfileProvenanceKinds)[number];

/** Visible issue classes; no conflict is silently resolved into a value. */
export const canonicalCandidateProfileIssueCodes = [
  "conflict-date",
  "conflict-title",
  "conflict-duration",
  "conflict-metric",
  "conflict-value",
  "duplicate",
  "omission",
] as const;
export type CanonicalCandidateProfileIssueCode =
  (typeof canonicalCandidateProfileIssueCodes)[number];

export const canonicalCandidateProfileIssueSeverities = ["error", "warning"] as const;
export type CanonicalCandidateProfileIssueSeverity =
  (typeof canonicalCandidateProfileIssueSeverities)[number];

export const canonicalCandidateProfileIssueStatuses = ["open", "acknowledged", "resolved"] as const;
export type CanonicalCandidateProfileIssueStatus =
  (typeof canonicalCandidateProfileIssueStatuses)[number];

/** Bounds keep a profile useful for a career history while keeping persistence predictable. */
export const maximumCanonicalCandidateProfileIdLength = 120 as const;
export const maximumCanonicalCandidateProfileFactCount = 2_048 as const;
export const maximumCanonicalCandidateProfileIssueCount = 1_024 as const;
export const maximumCanonicalCandidateProfileProvenanceCount = 32 as const;
export const maximumCanonicalCandidateProfileIssueFactReferenceCount = 64 as const;
export const maximumCanonicalCandidateProfileIssueSourceReferenceCount = 64 as const;
export const maximumCanonicalCandidateProfileFactIdLength = 120 as const;
export const maximumCanonicalCandidateProfileSubjectIdLength = 120 as const;
export const maximumCanonicalCandidateProfileFieldLength = 120 as const;
export const maximumCanonicalCandidateProfileValueLength = 2_000 as const;
/** An evidence quote is bounded like a fact value, the same bound the extraction proposal uses. */
export const maximumCanonicalCandidateProfileProvenanceQuoteLength =
  maximumCanonicalCandidateProfileValueLength;
export const maximumCanonicalCandidateProfileIssueMessageLength = 400 as const;

export interface CanonicalCandidateProfileProvenanceReferenceInput {
  readonly storeId: string;
  readonly knowledgeBaseId: string;
  readonly sourceId: string;
  readonly versionId: string;
  readonly kind: CanonicalCandidateProfileProvenanceKind;
}

export interface CanonicalCandidateProfileProvenanceReference {
  readonly storeId: CandidateKnowledgeStoreId;
  readonly knowledgeBaseId: CandidateKnowledgeBaseId;
  readonly sourceId: CandidateKnowledgeSourceId;
  readonly versionId: CandidateKnowledgeSourceVersionId;
  readonly kind: CanonicalCandidateProfileProvenanceKind;
}

/**
 * Only fact provenance may keep the exact grounded source quote for its cited source version; issue
 * source references never carry one. The quote is not part of the reference identity.
 */
export interface CanonicalCandidateProfileFactProvenanceReferenceInput
  extends CanonicalCandidateProfileProvenanceReferenceInput {
  readonly quote?: string;
}

export interface CanonicalCandidateProfileFactProvenanceReference
  extends CanonicalCandidateProfileProvenanceReference {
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

export interface CanonicalCandidateProfileFact {
  readonly id: string;
  readonly category: CanonicalCandidateProfileFactCategory;
  readonly subjectId?: string;
  readonly field: string;
  readonly value: string;
  readonly provenance: readonly CanonicalCandidateProfileFactProvenanceReference[];
}

export interface CanonicalCandidateProfileIssueInput {
  readonly id: string;
  readonly code: CanonicalCandidateProfileIssueCode;
  readonly severity: CanonicalCandidateProfileIssueSeverity;
  readonly status: CanonicalCandidateProfileIssueStatus;
  readonly message: string;
  readonly factIds?: readonly string[];
  readonly sourceRefs?: readonly CanonicalCandidateProfileProvenanceReferenceInput[];
}

export interface CanonicalCandidateProfileIssue {
  readonly id: string;
  readonly code: CanonicalCandidateProfileIssueCode;
  readonly severity: CanonicalCandidateProfileIssueSeverity;
  readonly status: CanonicalCandidateProfileIssueStatus;
  readonly message: string;
  readonly factIds: readonly string[];
  readonly sourceRefs: readonly CanonicalCandidateProfileProvenanceReference[];
}

export const maximumCanonicalCandidateProfileExtractionIdentityLength = 200 as const;

/** The extraction profile that shaped one extraction route, when the model has one. */
export interface CanonicalCandidateProfileExtractionProfileIdentity {
  readonly id: string;
  readonly version: number;
}

export const maximumCanonicalCandidateProfileSensitivityRuleCount = 200 as const;

/** The sensitivity rules version that filtered one knowledge base's sources. */
export interface CanonicalCandidateProfileSensitivityRulesIdentity {
  readonly storeId: string;
  readonly knowledgeBaseId: string;
  readonly rulesVersion: number;
  /** Lowercase SHA-256 hex of the canonical rules, as the store records it. */
  readonly rulesChecksum: string;
}

/**
 * The sensitivity filtering behind one extraction: the tiers kept out of provider requests and the
 * rules versions applied per knowledge base. An empty `rules` list records that no rules applied.
 */
export interface CanonicalCandidateProfileSensitivityIdentity {
  readonly excludedTiers: readonly SourceSensitivityTier[];
  readonly rules: readonly CanonicalCandidateProfileSensitivityRulesIdentity[];
}

export const maximumCanonicalCandidateProfileEvidenceKindCount = 2_048 as const;

/** The evidence kind one exact source version was extracted as. */
export interface CanonicalCandidateProfileSourceEvidenceKind {
  readonly storeId: string;
  readonly knowledgeBaseId: string;
  readonly sourceId: string;
  readonly versionId: string;
  readonly kind: CandidateEvidenceKind;
}

/**
 * Which model and prompt extracted a profile version. It lets a later derivation reuse facts only
 * when they came from the same route; it carries no source text, path, or credential.
 */
export interface CanonicalCandidateProfileExtractionIdentity {
  readonly company: string;
  readonly modelId: string;
  readonly promptTemplateVersion: string;
  readonly extractionProfile?: CanonicalCandidateProfileExtractionProfileIdentity;
  /** Optional so versions recorded before sensitivity filtering was tracked stay valid. */
  readonly sensitivity?: CanonicalCandidateProfileSensitivityIdentity;
  /**
   * The evidence kind each extracted source version was guided as, so a later derivation
   * re-extracts a source whose kind changed. Optional so earlier versions stay valid.
   */
  readonly evidenceKinds?: readonly CanonicalCandidateProfileSourceEvidenceKind[];
}

export interface CanonicalCandidateProfileInput {
  readonly schemaVersion?: number;
  readonly id: string;
  readonly version: number;
  readonly parentVersion: number | null;
  readonly status: CanonicalCandidateProfileStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly reviewedAt?: string;
  /** Optional for an empty draft; required whenever facts are present. */
  readonly candidateKnowledgeSelection?: CandidateKnowledgeSelectionSnapshotInput;
  /** Optional so profile versions created before extraction identity was recorded stay valid. */
  readonly extraction?: CanonicalCandidateProfileExtractionIdentity;
  readonly facts: readonly CanonicalCandidateProfileFactInput[];
  readonly issues?: readonly CanonicalCandidateProfileIssueInput[];
}

export interface CanonicalCandidateProfile {
  readonly schemaVersion: CanonicalCandidateProfileSchemaVersion;
  readonly id: CanonicalCandidateProfileId;
  readonly version: number;
  readonly parentVersion: number | null;
  readonly status: CanonicalCandidateProfileStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly reviewedAt?: string;
  readonly candidateKnowledgeSelection?: CandidateKnowledgeSelectionSnapshot;
  readonly extraction?: CanonicalCandidateProfileExtractionIdentity;
  readonly facts: readonly CanonicalCandidateProfileFact[];
  readonly issues: readonly CanonicalCandidateProfileIssue[];
}

const issueCodesAboutSeveralFacts: ReadonlySet<CanonicalCandidateProfileIssueCode> = new Set([
  "conflict-date",
  "conflict-title",
  "conflict-duration",
  "conflict-metric",
  "conflict-value",
  "duplicate",
] as const);

type SourceVersion = Pick<
  CanonicalCandidateProfileProvenanceReference,
  "storeId" | "knowledgeBaseId" | "sourceId" | "versionId"
>;
type AddIssue = (field: string, message: string) => void;

function sourceVersionKey(reference: SourceVersion): string {
  return JSON.stringify([
    reference.storeId,
    reference.knowledgeBaseId,
    reference.sourceId,
    reference.versionId,
  ]);
}

/** A reference's identity: its source version and kind, never its quote. */
function referenceKey(reference: CanonicalCandidateProfileProvenanceReference): string {
  return `${sourceVersionKey(reference)}\u0000${reference.kind}`;
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function selectedSourceVersions(
  selection: CandidateKnowledgeSelectionSnapshot | undefined,
): ReadonlySet<string> | undefined {
  if (selection === undefined) return undefined;
  return new Set(
    selection.entries.flatMap((entry) =>
      entry.sources.map((source) => sourceVersionKey({ ...entry, ...source })),
    ),
  );
}

function checkVersionsAndDates(profile: CanonicalCandidateProfile, issue: AddIssue): void {
  if (profile.version === 1 && profile.parentVersion !== null) {
    issue("profile.parentVersion", "version 1 must have parentVersion null.");
  }
  if (profile.version > 1 && profile.parentVersion !== profile.version - 1) {
    issue(
      "profile.parentVersion",
      "profile versions after version 1 must link to the immediate predecessor.",
    );
  }
  if (Date.parse(profile.updatedAt) < Date.parse(profile.createdAt)) {
    issue("profile.updatedAt", "must not precede createdAt.");
  }
  if (profile.status === "draft") {
    if (profile.reviewedAt !== undefined) {
      issue("profile.reviewedAt", "draft profiles must omit reviewedAt.");
    }
    return;
  }
  if (profile.reviewedAt === undefined) {
    issue("profile.reviewedAt", "reviewed profiles require reviewedAt.");
    return;
  }
  if (Date.parse(profile.reviewedAt) < Date.parse(profile.createdAt)) {
    issue("profile.reviewedAt", "must not precede createdAt.");
  }
  if (Date.parse(profile.reviewedAt) > Date.parse(profile.updatedAt)) {
    issue("profile.reviewedAt", "must not follow updatedAt.");
  }
}

/** Checks that references are unique and selected; answers their keys. */
function checkReferences(
  references: readonly CanonicalCandidateProfileProvenanceReference[],
  field: string,
  duplicateMessage: string,
  selected: ReadonlySet<string> | undefined,
  issue: AddIssue,
): ReadonlySet<string> {
  const seen = new Set<string>();
  for (const [index, reference] of references.entries()) {
    if (selected !== undefined && !selected.has(sourceVersionKey(reference))) {
      issue(
        `${field}[${index}]`,
        "must reference an exact source version in candidateKnowledgeSelection.",
      );
    }
    const key = referenceKey(reference);
    if (seen.has(key)) issue(`${field}[${index}]`, duplicateMessage);
    seen.add(key);
  }
  return seen;
}

function checkProfileIssue(
  profileIssue: CanonicalCandidateProfileIssue,
  field: string,
  factReferences: ReadonlyMap<string, ReadonlySet<string>>,
  selected: ReadonlySet<string> | undefined,
  issue: AddIssue,
): void {
  const factIds = new Set<string>();
  for (const [index, factId] of profileIssue.factIds.entries()) {
    if (factIds.has(factId)) issue(`${field}.factIds[${index}]`, "fact ids must be unique.");
    factIds.add(factId);
    if (!factReferences.has(factId)) {
      issue(`${field}.factIds[${index}]`, "must reference an existing profile fact.");
    }
  }
  checkReferences(
    profileIssue.sourceRefs,
    `${field}.sourceRefs`,
    "source references must be unique.",
    selected,
    issue,
  );
  if (profileIssue.sourceRefs.length > 0 && selected === undefined) {
    issue(`${field}.sourceRefs`, "requires a bound candidateKnowledgeSelection.");
  }
  if (!issueCodesAboutSeveralFacts.has(profileIssue.code)) return;
  if (factIds.size < 2) {
    issue(
      `${field}.factIds`,
      "conflict and duplicate issues must involve at least two distinct profile facts.",
    );
  }
  for (const [index, reference] of profileIssue.sourceRefs.entries()) {
    const key = referenceKey(reference);
    if (![...factIds].some((factId) => factReferences.get(factId)?.has(key))) {
      issue(
        `${field}.sourceRefs[${index}]`,
        "must reference a provenance source on one of the involved profile facts.",
      );
    }
  }
}

function profileRuleIssues(profile: CanonicalCandidateProfile): readonly SemanticValidationIssue[] {
  const issues: SemanticValidationIssue[] = [];
  const issue: AddIssue = (field, message) => addIssue(issues, "invalid-value", field, message);
  checkVersionsAndDates(profile, issue);

  const selected = selectedSourceVersions(profile.candidateKnowledgeSelection);
  const reviewed = profile.status === "reviewed";
  if (profile.facts.length > 0 && selected === undefined) {
    issue(
      "profile.candidateKnowledgeSelection",
      "is required when profile facts are present so every fact can bind to an exact source version.",
    );
  }
  if (reviewed && selected === undefined) {
    issue(
      "profile.candidateKnowledgeSelection",
      "reviewed profiles require a bound candidateKnowledgeSelection.",
    );
  }
  if (reviewed && profile.facts.length === 0) {
    issue("profile.facts", "reviewed profiles require at least one fact.");
  }

  const factReferences = new Map<string, ReadonlySet<string>>();
  for (const [index, fact] of profile.facts.entries()) {
    const field = `profile.facts[${index}]`;
    const references = checkReferences(
      fact.provenance,
      `${field}.provenance`,
      "provenance references must be unique.",
      selected,
      issue,
    );
    if (!fact.provenance.some((reference) => reference.kind === "candidate-provided")) {
      issue(`${field}.provenance`, "must include at least one candidate-provided reference.");
    }
    if (factReferences.has(fact.id)) issue(`${field}.id`, "fact ids must be unique.");
    factReferences.set(fact.id, references);
  }

  const issueIds = new Set<string>();
  for (const [index, profileIssue] of profile.issues.entries()) {
    const field = `profile.issues[${index}]`;
    checkProfileIssue(profileIssue, field, factReferences, selected, issue);
    if (issueIds.has(profileIssue.id)) issue(`${field}.id`, "issue ids must be unique.");
    issueIds.add(profileIssue.id);
  }
  if (reviewed && profile.issues.some((profileIssue) => profileIssue.status === "open")) {
    issue(
      "profile.status",
      "every profile issue must be acknowledged or resolved before a profile can be reviewed; open errors and warnings are blockers.",
    );
  }
  return issues;
}

function sortedReferences<Reference extends CanonicalCandidateProfileProvenanceReference>(
  references: readonly Reference[],
): readonly Reference[] {
  return [...references].sort((left, right) =>
    compareStrings(referenceKey(left), referenceKey(right)),
  );
}

/**
 * Applies the rules that span a profile's fields and puts its lists in canonical order. The shape
 * of each field is the profile schema's to check: call this through `canonicalCandidateProfileSchema`.
 */
export function createCanonicalCandidateProfile(
  profile: CanonicalCandidateProfile,
): CanonicalCandidateProfile {
  const issues = profileRuleIssues(profile);
  if (issues.length > 0) throw new SemanticValidationError(issues);
  return cloneAndFreeze({
    ...profile,
    facts: profile.facts
      .map((fact) => ({ ...fact, provenance: sortedReferences(fact.provenance) }))
      .sort((left, right) => compareStrings(left.id, right.id)),
    issues: profile.issues
      .map((issue) => ({
        ...issue,
        factIds: [...issue.factIds].sort(),
        sourceRefs: sortedReferences(issue.sourceRefs),
      }))
      .sort((left, right) => compareStrings(left.id, right.id)),
  });
}
