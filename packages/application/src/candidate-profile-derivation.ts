import { createHash } from "node:crypto";

import {
  type CandidateKnowledgeSelectionSnapshot,
  type CanonicalCandidateProfileExtractionIdentity,
  maximumCanonicalCandidateProfileIdLength,
  maximumCanonicalCandidateProfileIssueCount,
  maximumCanonicalCandidateProfileIssueSourceReferenceCount,
} from "@draft-loop/domain";
import type { CandidateEvidenceKind } from "@draft-loop/domain/candidate-evidence-kind";
import type { SourceSensitivityTier } from "@draft-loop/domain/source-sensitivity";
import { ingestBytes as defaultIngestBytes, type IngestionResult } from "@draft-loop/ingestion";
import type {
  CanonicalCandidateProfileIssue,
  CanonicalCandidateProfileProvenanceReference,
} from "@draft-loop/schemas";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";
import type { CandidateKnowledgeRunStore } from "@draft-loop/storage/run-knowledge-store";

import type { AccomplishmentLedgerSource } from "./accomplishment-ledger-derivation.js";
import { buildCanonicalCandidateProfile } from "./candidate-profile.js";
import {
  type CandidateProfileCapacityLimit,
  candidateProfileCapacityFailureMessage,
  candidateProfileCapacityLimitOf,
} from "./candidate-profile-capacity-failure.js";
import {
  type CanonicalCandidateProfileDerivationEstimate,
  type CanonicalProfileExtractionBudget,
  estimateCanonicalProfileExtraction,
} from "./candidate-profile-derivation-estimate.js";
import {
  type CanonicalCandidateProfileExtractionMaterial,
  type CanonicalCandidateProfileExtractionPort,
  maximumCanonicalCandidateProfileExtractionSourceCharacters,
  processCanonicalCandidateProfileExtraction,
  reconcileCanonicalCandidateProfileFacts,
} from "./candidate-profile-extraction.js";
import {
  currentSensitivityIdentity,
  planIncrementalCanonicalProfileExtraction,
} from "./candidate-profile-incremental.js";
import { candidateProfileSourceTooLargeMessage } from "./candidate-profile-input-error.js";
import type { CanonicalCandidateProfilePersistenceService } from "./candidate-profile-persistence.js";
import { readPreviousSourceTexts } from "./candidate-profile-previous-sources.js";
import { profileSectionReuseEnabled } from "./candidate-profile-section-reuse.js";
import {
  effectiveCandidateEvidenceKind,
  recordedCanonicalProfileEvidenceKinds,
} from "./canonical-profile-evidence-kinds.js";
import type { CanonicalProfileExtractionProgressListener } from "./canonical-profile-extraction-progress.js";
import {
  type CanonicalProfileSensitivityRulesApplied,
  filterSourceTextForCanonicalProfile,
} from "./canonical-profile-sensitivity-filter.js";
import {
  canonicalProfileUnboundableSourceMessage,
  partitionCanonicalProfileUnboundableSources,
} from "./canonical-profile-unboundable-sources.js";
import {
  type CandidateKnowledgeStoreService,
  type CreateKnowledgeSelectionSnapshotSelection,
  createCandidateKnowledgeStoreService,
} from "./knowledge-base.js";
import { openKnowledgeStore as openActiveKnowledgeStore } from "./knowledge-store-opener.js";

export const canonicalCandidateProfileDerivationApprovalErrorMessage =
  "Canonical candidate profile derivation requires explicit provider-data approval.";
export const canonicalCandidateProfileDerivationErrorMessage =
  "The canonical candidate profile could not be derived from the selected knowledge.";
export const canonicalCandidateProfileSelectionStaleErrorMessage =
  "The selected candidate knowledge changed during profile derivation.";

const safeIdentifierPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

export interface DeriveCanonicalCandidateProfileCommand {
  readonly workspaceId: string;
  readonly profileId: string;
  readonly selections: readonly CreateKnowledgeSelectionSnapshotSelection[];
  readonly combinationApproved?: boolean;
  /** Visible approval boundary before candidate material may reach the configured provider. */
  readonly allowProviderData: boolean;
  readonly createdAt?: string;
  readonly signal?: AbortSignal;
  readonly onProgress?: CanonicalProfileExtractionProgressListener;
  /**
   * Sensitivity tiers withheld from extraction. Defaults to the consent-off tiers (`never-share`
   * and `sensitive`); a workspace that allowed sensitive sections passes its own set.
   */
  readonly excludedSensitivityTiers?: ReadonlySet<SourceSensitivityTier>;
  /**
   * Extract every selected source again. By default only new or changed sources are extracted and
   * the facts of unchanged source versions are reused from the latest profile version.
   */
  readonly fullExtraction?: boolean;
}

/** Optional derivation fields forwarded from the selection binding and the caller's command. */
export function canonicalProfileDerivationOptions(
  binding: { readonly combinationApproved?: boolean },
  command: Pick<
    DeriveCanonicalCandidateProfileCommand,
    "createdAt" | "signal" | "onProgress" | "fullExtraction"
  >,
): Pick<
  DeriveCanonicalCandidateProfileCommand,
  "combinationApproved" | "createdAt" | "signal" | "onProgress" | "fullExtraction"
> {
  return {
    ...(binding.combinationApproved === undefined
      ? {}
      : { combinationApproved: binding.combinationApproved }),
    ...(command.createdAt === undefined ? {} : { createdAt: command.createdAt }),
    ...(command.signal === undefined ? {} : { signal: command.signal }),
    ...(command.onProgress === undefined ? {} : { onProgress: command.onProgress }),
    ...(command.fullExtraction === undefined ? {} : { fullExtraction: command.fullExtraction }),
  };
}

/** The saved profile version plus how sensitivity rules shaped what was sent for extraction. */
export interface CanonicalCandidateProfileDerivationResult
  extends CanonicalCandidateProfileVersionRecord {
  /**
   * The sensitivity rules version that filtered each knowledge base's sources. Omitted when no
   * selected knowledge base has rules. The saved profile version records the same versions, with
   * the excluded tiers, in its extraction identity so a later derivation can reuse sources.
   */
  readonly sensitivityRulesApplied?: readonly CanonicalProfileSensitivityRulesApplied[];
  /** Selected source versions whose facts came from the latest profile version unchanged. */
  readonly reusedSourceCount: number;
  /** Selected source versions sent for extraction in this derivation. */
  readonly extractedSourceCount: number;
}

/** What an estimate reads: the derivation's selection and options, with nothing to approve. */
export type EstimateCanonicalCandidateProfileDerivationCommand = Omit<
  DeriveCanonicalCandidateProfileCommand,
  "allowProviderData" | "signal" | "onProgress"
>;

type PreparedDerivationCommand = EstimateCanonicalCandidateProfileDerivationCommand;

export interface CanonicalCandidateProfileDerivationService {
  readonly deriveCanonicalCandidateProfile: (
    command: DeriveCanonicalCandidateProfileCommand,
  ) => Promise<CanonicalCandidateProfileDerivationResult>;
  /** What a derivation would send now, without calling a model (#3182). */
  readonly estimateCanonicalCandidateProfileDerivation: (
    command: EstimateCanonicalCandidateProfileDerivationCommand,
  ) => Promise<CanonicalCandidateProfileDerivationEstimate>;
  /**
   * The selected source versions as a derivation would send them, withheld text taken out, for
   * the accomplishment ledger (#3518). Calls no model.
   */
  readonly readCanonicalProfileSources: (
    command: EstimateCanonicalCandidateProfileDerivationCommand,
  ) => Promise<readonly AccomplishmentLedgerSource[]>;
}

export interface CanonicalCandidateProfileDerivationDependencies {
  readonly persistence: Pick<
    CanonicalCandidateProfilePersistenceService,
    "getLatestCanonicalCandidateProfile" | "saveCanonicalCandidateProfile"
  >;
  readonly extractor: CanonicalCandidateProfileExtractionPort;
  /** The model and prompt behind `extractor`; recorded on every derived profile version. */
  readonly extractionIdentity?: CanonicalCandidateProfileExtractionIdentity;
  /** The extraction model's output budget and price, for estimates. */
  readonly extractionBudget?: CanonicalProfileExtractionBudget;
  readonly knowledgeService?: Pick<
    CandidateKnowledgeStoreService,
    "createKnowledgeSelectionSnapshot"
  >;
  readonly openKnowledgeStore?: (root: string) => Promise<CandidateKnowledgeRunStore>;
  readonly ingestBytes?: typeof defaultIngestBytes;
  readonly now?: () => string;
  /** Read only the changed sections of a changed source; defaults to the host's setting. */
  readonly sectionReuse?: boolean;
}

interface MaterializationResult {
  readonly materials: readonly CanonicalCandidateProfileExtractionMaterial[];
  readonly failedReferences: readonly CanonicalCandidateProfileProvenanceReference[];
  readonly oversizedReferences: readonly CanonicalCandidateProfileProvenanceReference[];
  /** Sources whose every section was excluded by sensitivity rules; they are never extracted. */
  readonly fullyExcludedReferences: readonly CanonicalCandidateProfileProvenanceReference[];
  readonly sensitivityRulesApplied: readonly CanonicalProfileSensitivityRulesApplied[];
}

type NormalizedSourceResult =
  | { readonly status: "normalized"; readonly source: NonNullable<IngestionResult["source"]> }
  | { readonly status: "failed" }
  | { readonly status: "oversized" };

const sourceNormalizationFailureMessage =
  "Selected candidate knowledge could not be normalized; candidate review is required.";
const sourceFullyExcludedMessage =
  "Every section of a selected source is excluded by its knowledge base's sensitivity rules, so it was not used for profile derivation.";
const sourceTooLargeMessage = candidateProfileSourceTooLargeMessage();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function digest(parts: readonly string[]): string {
  return createHash("sha256").update(parts.join("\u0000"), "utf8").digest("hex");
}

function referenceKey(reference: CanonicalCandidateProfileProvenanceReference): string {
  return JSON.stringify([
    reference.storeId,
    reference.knowledgeBaseId,
    reference.sourceId,
    reference.versionId,
    reference.kind,
  ]);
}

function assertIdentity(value: unknown): asserts value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > maximumCanonicalCandidateProfileIdLength ||
    !safeIdentifierPattern.test(value)
  ) {
    throw new Error(canonicalCandidateProfileDerivationErrorMessage);
  }
}

function requireTimestamp(value: string): string {
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(value) ||
    Number.isNaN(Date.parse(value))
  ) {
    throw new Error(canonicalCandidateProfileDerivationErrorMessage);
  }
  return value;
}

function selectionEntriesEqual(
  left: CandidateKnowledgeSelectionSnapshot,
  right: CandidateKnowledgeSelectionSnapshot,
): boolean {
  return JSON.stringify(left.entries) === JSON.stringify(right.entries);
}

function assertSnapshotIdentities(snapshot: CandidateKnowledgeSelectionSnapshot): void {
  for (const entry of snapshot.entries) {
    assertIdentity(entry.storeId);
    assertIdentity(entry.knowledgeBaseId);
    for (const source of entry.sources) {
      assertIdentity(source.sourceId);
      assertIdentity(source.versionId);
      assertIdentity(source.lifecycleRevision.versionId);
    }
  }
}

function sourceReference(
  storeId: string,
  knowledgeBaseId: string,
  sourceId: string,
  versionId: string,
): CanonicalCandidateProfileProvenanceReference {
  return {
    storeId,
    knowledgeBaseId,
    sourceId,
    versionId,
    kind: "candidate-provided",
  };
}

function materialSourceId(reference: CanonicalCandidateProfileProvenanceReference): string {
  return `profile-source-${digest([referenceKey(reference)]).slice(0, 32)}`;
}

function normalizedSource(
  result: IngestionResult,
  expectedChecksum: string,
  expectedSizeBytes: number,
): NormalizedSourceResult {
  const source = result.source;
  if (
    source === null ||
    result.issues.length > 0 ||
    source.issues.length > 0 ||
    source.checksum !== expectedChecksum ||
    source.sizeBytes !== expectedSizeBytes ||
    source.text.trim().length === 0
  ) {
    return { status: "failed" };
  }
  if (source.text.length > maximumCanonicalCandidateProfileExtractionSourceCharacters) {
    return { status: "oversized" };
  }
  return { status: "normalized", source };
}

async function closeQuietly(handle: CandidateKnowledgeRunStore | undefined): Promise<void> {
  if (handle === undefined) return;
  try {
    await handle.close();
  } catch {
    // The caller reports one fixed path-free derivation failure.
  }
}

async function materializeSelection(
  snapshot: CandidateKnowledgeSelectionSnapshot,
  selections: readonly CreateKnowledgeSelectionSnapshotSelection[],
  openKnowledgeStore: (root: string) => Promise<CandidateKnowledgeRunStore>,
  ingestBytes: typeof defaultIngestBytes,
  excludedSensitivityTiers: ReadonlySet<SourceSensitivityTier> | undefined,
): Promise<MaterializationResult> {
  const materials: CanonicalCandidateProfileExtractionMaterial[] = [];
  const failedReferences: CanonicalCandidateProfileProvenanceReference[] = [];
  const oversizedReferences: CanonicalCandidateProfileProvenanceReference[] = [];
  const fullyExcludedReferences: CanonicalCandidateProfileProvenanceReference[] = [];
  const sensitivityRulesApplied: CanonicalProfileSensitivityRulesApplied[] = [];
  const logicalSelections = new Set<string>();

  for (const selection of selections) {
    let handle: CandidateKnowledgeRunStore | undefined;
    try {
      handle = await openKnowledgeStore(selection.storeRoot);
      const storeId = handle.descriptor.id;
      const logicalKey = JSON.stringify([storeId, selection.knowledgeBaseId]);
      if (logicalSelections.has(logicalKey)) {
        throw new Error(canonicalCandidateProfileDerivationErrorMessage);
      }
      logicalSelections.add(logicalKey);
      const entry = snapshot.entries.find(
        (candidate) =>
          candidate.storeId === storeId && candidate.knowledgeBaseId === selection.knowledgeBaseId,
      );
      if (entry === undefined) throw new Error(canonicalCandidateProfileSelectionStaleErrorMessage);

      // Fail closed: a store that cannot report its rules must not send unfiltered text.
      const sensitivityRules = await handle.getCandidateKnowledgeSourceSensitivityRules(
        entry.knowledgeBaseId,
      );
      const evidenceKindOverrides = new Map<string, CandidateEvidenceKind>();
      for (const record of await handle.listCandidateKnowledgeSourceEvidenceKindOverrides(
        entry.knowledgeBaseId,
      )) {
        if (record.kind !== null) evidenceKindOverrides.set(record.sourceId, record.kind);
      }
      if (sensitivityRules !== undefined) {
        sensitivityRulesApplied.push({
          storeId: entry.storeId,
          knowledgeBaseId: entry.knowledgeBaseId,
          rulesVersion: sensitivityRules.version,
          rulesChecksum: sensitivityRules.checksum,
        });
      }

      for (const selectedSource of entry.sources) {
        const reference = sourceReference(
          entry.storeId,
          entry.knowledgeBaseId,
          selectedSource.sourceId,
          selectedSource.versionId,
        );
        const content = await handle.readManagedCandidateKnowledgeSourceVersion(
          entry.knowledgeBaseId,
          selectedSource.sourceId,
          selectedSource.versionId,
        );
        if (
          content === undefined ||
          content.metadata.knowledgeBaseId !== entry.knowledgeBaseId ||
          content.metadata.sourceId !== selectedSource.sourceId ||
          content.metadata.id !== selectedSource.versionId ||
          content.metadata.id !== selectedSource.lifecycleRevision.versionId ||
          content.metadata.version !== selectedSource.lifecycleRevision.version ||
          content.metadata.createdAt !== selectedSource.lifecycleRevision.createdAt ||
          selectedSource.lifecycleRevision.managed !== true
        ) {
          throw new Error(canonicalCandidateProfileSelectionStaleErrorMessage);
        }

        const id = materialSourceId(reference);
        const ingested = await ingestBytes(
          { path: id, mediaType: content.metadata.mediaType },
          content.bytes,
          { maxSourceBytes: content.metadata.sizeBytes || 1 },
        );
        const normalized = normalizedSource(
          ingested,
          content.metadata.checksum,
          content.metadata.sizeBytes,
        );
        if (normalized.status === "failed") {
          failedReferences.push(reference);
          continue;
        }
        if (normalized.status === "oversized") {
          oversizedReferences.push(reference);
          continue;
        }
        const { source } = normalized;
        const filtered = filterSourceTextForCanonicalProfile(
          source.text,
          source.mediaType,
          sensitivityRules?.rules,
          excludedSensitivityTiers,
        );
        if (filtered.status === "fully-excluded") {
          fullyExcludedReferences.push(reference);
          continue;
        }
        const override = evidenceKindOverrides.get(selectedSource.sourceId);
        const displayName =
          override === undefined
            ? (
                await handle.getCandidateKnowledgeSource(
                  entry.knowledgeBaseId,
                  selectedSource.sourceId,
                )
              )?.displayName
            : undefined;
        materials.push({
          id,
          mediaType: source.mediaType,
          checksum: source.checksum,
          text: filtered.status === "filtered" ? filtered.text : source.text,
          // Detection reads the whole normalized text, as the CLI and desktop do when they show it.
          evidenceKind: effectiveCandidateEvidenceKind({
            text: source.text,
            mediaType: source.mediaType,
            ...(displayName === undefined ? {} : { displayName }),
            ...(override === undefined ? {} : { override }),
          }),
          reference,
          ...(filtered.status === "filtered" ? { sensitivity: filtered.guard } : {}),
        });
      }
    } finally {
      await closeQuietly(handle);
    }
  }
  if (logicalSelections.size !== snapshot.entries.length) {
    throw new Error(canonicalCandidateProfileSelectionStaleErrorMessage);
  }
  return {
    materials,
    failedReferences,
    oversizedReferences,
    fullyExcludedReferences,
    sensitivityRulesApplied,
  };
}

function materializationIssue(
  namespace:
    | "source-normalization-failure"
    | "source-too-large"
    | "source-fully-excluded"
    | "profile-capacity",
  message: string,
  references: readonly CanonicalCandidateProfileProvenanceReference[],
  severity: CanonicalCandidateProfileIssue["severity"] = "error",
): CanonicalCandidateProfileIssue {
  const uniqueReferences = [
    ...new Map(references.map((reference) => [referenceKey(reference), reference])).entries(),
  ]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, reference]) => reference)
    .slice(0, maximumCanonicalCandidateProfileIssueSourceReferenceCount);
  return {
    id: `profile-issue-${digest([namespace, ...uniqueReferences.map(referenceKey)]).slice(0, 32)}`,
    code: "omission",
    severity,
    status: "open",
    message,
    factIds: [],
    sourceRefs: uniqueReferences,
  };
}

function operationId(profileId: string, snapshot: CandidateKnowledgeSelectionSnapshot): string {
  const references = snapshot.entries.flatMap((entry) =>
    entry.sources.map((source) =>
      referenceKey(
        sourceReference(entry.storeId, entry.knowledgeBaseId, source.sourceId, source.versionId),
      ),
    ),
  );
  return `profile-derivation-${digest([profileId, snapshot.capturedAt, ...references]).slice(0, 32)}`;
}

/** Create a provider-backed, exact-CKB derivation service without exposing managed paths. */
export function createCanonicalCandidateProfileDerivationService(
  dependencies: CanonicalCandidateProfileDerivationDependencies,
): CanonicalCandidateProfileDerivationService {
  const knowledgeService = dependencies.knowledgeService ?? createCandidateKnowledgeStoreService();
  // The driver's opener: a local folder, or the hosted service's store by its reference.
  const openKnowledgeStore = dependencies.openKnowledgeStore ?? openActiveKnowledgeStore;
  const ingestBytes = dependencies.ingestBytes ?? defaultIngestBytes;
  const now = dependencies.now ?? (() => new Date().toISOString());

  /**
   * Everything a derivation knows before it calls a model: the selection snapshot, the sources as
   * they would be sent, and which of them the latest version's facts already cover.
   */
  const prepare = async (command: PreparedDerivationCommand) => {
    assertIdentity(command.workspaceId);
    assertIdentity(command.profileId);
    if (!Array.isArray(command.selections) || command.selections.length === 0) {
      throw new Error(canonicalCandidateProfileDerivationErrorMessage);
    }
    const selections = command.selections.map((selection) => {
      if (
        !isRecord(selection) ||
        typeof selection.storeRoot !== "string" ||
        selection.storeRoot.length === 0 ||
        typeof selection.knowledgeBaseId !== "string"
      ) {
        throw new Error(canonicalCandidateProfileDerivationErrorMessage);
      }
      const knowledgeBaseId = selection.knowledgeBaseId.trim();
      assertIdentity(knowledgeBaseId);
      return { storeRoot: selection.storeRoot, knowledgeBaseId };
    });
    const createdAt = requireTimestamp(command.createdAt ?? now());
    const selectionCommand = {
      selections,
      ...(command.combinationApproved === undefined
        ? {}
        : { combinationApproved: command.combinationApproved }),
    };
    const snapshot = await knowledgeService.createKnowledgeSelectionSnapshot(selectionCommand);
    assertSnapshotIdentities(snapshot);
    const materialization = await materializeSelection(
      snapshot,
      selections,
      openKnowledgeStore,
      ingestBytes,
      command.excludedSensitivityTiers,
    );
    const refreshedSnapshot =
      await knowledgeService.createKnowledgeSelectionSnapshot(selectionCommand);
    if (!selectionEntriesEqual(snapshot, refreshedSnapshot)) {
      throw new Error(canonicalCandidateProfileSelectionStaleErrorMessage);
    }

    const sensitivity = currentSensitivityIdentity(
      command.excludedSensitivityTiers,
      materialization.sensitivityRulesApplied,
    );
    const latest = await dependencies.persistence.getLatestCanonicalCandidateProfile(
      command.workspaceId,
      command.profileId,
    );
    const bySection =
      command.fullExtraction !== true &&
      (dependencies.sectionReuse ?? profileSectionReuseEnabled());
    const plan = planIncrementalCanonicalProfileExtraction({
      latest,
      identity: dependencies.extractionIdentity,
      fullExtraction: command.fullExtraction === true,
      snapshot,
      materials: materialization.materials,
      sensitivity,
      ...(bySection
        ? {
            previousTexts: await readPreviousSourceTexts(latest, materialization.materials, {
              storeRoots: selections.map((selection) => selection.storeRoot),
              openKnowledgeStore,
              ingestBytes,
            }),
          }
        : {}),
    });
    return { selectionCommand, snapshot, materialization, sensitivity, plan, createdAt };
  };

  const deriveCanonicalCandidateProfile = async (
    command: DeriveCanonicalCandidateProfileCommand,
  ): Promise<CanonicalCandidateProfileDerivationResult> => {
    if (!isRecord(command) || command.allowProviderData !== true) {
      throw new Error(canonicalCandidateProfileDerivationApprovalErrorMessage);
    }
    try {
      const { selectionCommand, snapshot, materialization, sensitivity, plan, createdAt } =
        await prepare(command);
      // Only the sources sent now can be too large to window (#2729): an unchanged large source
      // keeps its facts and is not sent, so other sources joining the selection cannot drop it.
      const { boundable, unboundable } = partitionCanonicalProfileUnboundableSources(
        plan.materials,
      );
      const unboundableReferences = unboundable.map((material) => material.reference);
      const unboundableKeys = new Set(unboundableReferences.map(referenceKey));
      const extraction =
        boundable.length === 0
          ? { facts: [], issues: [] }
          : await processCanonicalCandidateProfileExtraction(dependencies.extractor, {
              operationId: operationId(command.profileId, snapshot),
              sources: boundable,
              allowProviderData: true,
              ...(command.signal === undefined ? {} : { signal: command.signal }),
              ...(command.onProgress === undefined ? {} : { onProgress: command.onProgress }),
            });
      const freshlyExtracted = plan.withoutContextFacts?.(extraction) ?? extraction;
      let capacityLimit: CandidateProfileCapacityLimit | undefined;
      let extracted = freshlyExtracted;
      if (plan.reusedSourceCount > 0 || plan.reusedFacts.length > 0) {
        try {
          extracted = reconcileCanonicalCandidateProfileFacts({
            reusedFacts: plan.reusedFacts,
            carriedIssues: plan.carriedIssues,
            extracted: freshlyExtracted,
          });
        } catch (error) {
          capacityLimit = candidateProfileCapacityLimitOf(error);
          if (capacityLimit === undefined) throw error;
        }
      }
      let issues = [
        ...extracted.issues,
        ...(materialization.oversizedReferences.length === 0
          ? []
          : [
              materializationIssue(
                "source-too-large",
                sourceTooLargeMessage,
                materialization.oversizedReferences,
              ),
            ]),
        ...(unboundableReferences.length === 0
          ? []
          : [
              materializationIssue(
                "source-too-large",
                canonicalProfileUnboundableSourceMessage,
                unboundableReferences,
              ),
            ]),
        ...(materialization.fullyExcludedReferences.length === 0
          ? []
          : [
              materializationIssue(
                "source-fully-excluded",
                sourceFullyExcludedMessage,
                materialization.fullyExcludedReferences,
                "warning",
              ),
            ]),
        ...(materialization.failedReferences.length === 0
          ? []
          : [
              materializationIssue(
                "source-normalization-failure",
                sourceNormalizationFailureMessage,
                materialization.failedReferences,
              ),
            ]),
      ];
      if (
        capacityLimit === undefined &&
        issues.length > maximumCanonicalCandidateProfileIssueCount
      ) {
        capacityLimit = "issues";
      }
      if (capacityLimit !== undefined) {
        // Record a failed generation like any other extraction failure instead of throwing.
        extracted = { facts: [], issues: [] };
        issues = [
          materializationIssue(
            "profile-capacity",
            candidateProfileCapacityFailureMessage(capacityLimit),
            snapshot.entries.flatMap((entry) =>
              entry.sources.map((source) =>
                sourceReference(
                  entry.storeId,
                  entry.knowledgeBaseId,
                  source.sourceId,
                  source.versionId,
                ),
              ),
            ),
          ),
        ];
      }
      const finalSnapshot =
        await knowledgeService.createKnowledgeSelectionSnapshot(selectionCommand);
      if (!selectionEntriesEqual(snapshot, finalSnapshot)) {
        throw new Error(canonicalCandidateProfileSelectionStaleErrorMessage);
      }
      const latest = await dependencies.persistence.getLatestCanonicalCandidateProfile(
        command.workspaceId,
        command.profileId,
      );
      const profile = buildCanonicalCandidateProfile({
        id: command.profileId,
        version: latest === undefined ? 1 : latest.profile.version + 1,
        parentVersion: latest === undefined ? null : latest.profile.version,
        status: "draft",
        createdAt: latest?.profile.createdAt ?? createdAt,
        updatedAt: createdAt,
        candidateKnowledgeSelection: snapshot,
        ...(dependencies.extractionIdentity === undefined
          ? {}
          : {
              extraction: {
                ...dependencies.extractionIdentity,
                sensitivity,
                // A source left out as too large was not extracted, so no kind vouches for it.
                evidenceKinds: recordedCanonicalProfileEvidenceKinds(
                  materialization.materials.filter(
                    (material) => !unboundableKeys.has(referenceKey(material.reference)),
                  ),
                ),
              },
            }),
        facts: extracted.facts,
        issues,
      });
      const saved = await dependencies.persistence.saveCanonicalCandidateProfile(
        command.workspaceId,
        profile,
      );
      return {
        ...saved,
        ...(materialization.sensitivityRulesApplied.length === 0
          ? {}
          : { sensitivityRulesApplied: materialization.sensitivityRulesApplied }),
        reusedSourceCount: plan.reusedSourceCount,
        extractedSourceCount: plan.extractedSourceCount,
      };
    } catch (error) {
      if (
        command.signal?.aborted === true ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        throw error;
      }
      if (
        error instanceof Error &&
        error.message === canonicalCandidateProfileSelectionStaleErrorMessage
      ) {
        throw error;
      }
      // The message stays fixed for users; the cause is for local content-free diagnostics only.
      throw new Error(canonicalCandidateProfileDerivationErrorMessage, { cause: error });
    }
  };

  const readCanonicalProfileSources = async (
    command: EstimateCanonicalCandidateProfileDerivationCommand,
  ): Promise<readonly AccomplishmentLedgerSource[]> => {
    if (!isRecord(command)) throw new Error(canonicalCandidateProfileDerivationErrorMessage);
    const { materialization } = await prepare(command);
    return materialization.materials.map(({ reference, text }) => ({ reference, text }));
  };

  const estimateCanonicalCandidateProfileDerivation = async (
    command: EstimateCanonicalCandidateProfileDerivationCommand,
  ): Promise<CanonicalCandidateProfileDerivationEstimate> => {
    if (!isRecord(command)) throw new Error(canonicalCandidateProfileDerivationErrorMessage);
    let plan: Awaited<ReturnType<typeof prepare>>["plan"];
    try {
      ({ plan } = await prepare(command));
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === canonicalCandidateProfileSelectionStaleErrorMessage
      ) {
        throw error;
      }
      throw new Error(canonicalCandidateProfileDerivationErrorMessage, { cause: error });
    }
    const { boundable } = partitionCanonicalProfileUnboundableSources(plan.materials);
    return estimateCanonicalProfileExtraction({
      sources: boundable.map((material) => ({ id: material.id, text: material.text })),
      reusedSourceCount: plan.reusedSourceCount,
      ...(dependencies.extractionBudget === undefined
        ? {}
        : { budget: dependencies.extractionBudget }),
    });
  };

  return Object.freeze({
    deriveCanonicalCandidateProfile,
    estimateCanonicalCandidateProfileDerivation,
    readCanonicalProfileSources,
  });
}
