import {
  createApplicationService,
  createHostedApplicationDriver,
  createHostedKnowledgeIntake,
  createHostedSensitivityRules,
  type RunBudgetCeiling,
  withRunBudgetDefaults,
} from "@draft-loop/application";
import { createCareerCertifications } from "@draft-loop/application/career-certifications";
import { createCareerRepositories } from "@draft-loop/application/career-repositories";
import { careerRepositoryEvidence } from "@draft-loop/application/career-repository-evidence";
import { createFactUsageService } from "@draft-loop/application/fact-usage";
import { type FeatureReach, featureFor } from "@draft-loop/application/feature-previews";
import {
  hostedKnowledgeLocation,
  hostedKnowledgeStoreId,
} from "@draft-loop/application/hosted-knowledge-location";
import { createPreferenceSuggestions } from "@draft-loop/application/preference-suggestions";
import {
  repositoryProfilePorts,
  repositorySourcePublisher,
} from "@draft-loop/application/repository-fact-ports";
import { removeRepositoryFacts } from "@draft-loop/application/repository-fact-reading";
import { createWorkJournalService } from "@draft-loop/application/work-journal";
import { createWorkJournalProfile } from "@draft-loop/application/work-journal-profile";
import { createWritingSamplesService } from "@draft-loop/application/writing-samples";
import { createRuleContentScreener } from "@draft-loop/ingestion/content-screening-rules";
import type { GithubReader } from "@draft-loop/ingestion/github-repository";
import { openRunQueue } from "@draft-loop/run-queue";
import type { BlobStoragePort } from "@draft-loop/storage";
import {
  hostedApplicationPorts,
  hostedKnowledgeStoreReference,
  hostedWorkspaceReference,
  openPostgresReadableExports,
  openPostgresRecordArchives,
  openPostgresTenancy,
  type PostgresTenancy,
  type PostgresTenantStorage,
} from "@draft-loop/storage-postgres";

import { openTenantBlobs } from "./blob-backend.js";
import type { BriefExtractions } from "./brief-extraction.js";
import type { HostedStorageConfig } from "./config.js";
import {
  type ContentScreeningSetup,
  createHostedContentScreening,
  rulesScreeningSetup,
} from "./content-screening-service.js";
import type { TenantEntitlementsFor } from "./entitlement-gate.js";
import type { AccomplishmentLedgers } from "./ledger-routes.js";
import type { MaterialReviews } from "./material-reviews.js";
import type { OperatorTenantFor } from "./operator-plan-routes.js";
import { createPostgresIdempotencyStore } from "./postgres-idempotency.js";
import type { ProfileDerivations } from "./profile-routes.js";
import { apiProviderOptions } from "./provider-boundary.js";
import { currentRequestId, currentTraceparent } from "./request-trace.js";
import type { ResearchRuns } from "./research-runs.js";
import type { TenantApplication, TenantApplications } from "./tenant-context.js";
import { enqueueThenWake, noWake, type WakeWorker } from "./worker-wake.js";

export { hostedKnowledgeLocation, hostedKnowledgeStoreId };

export interface HostedTenants {
  readonly tenants: TenantApplications;
  readonly close: () => Promise<void>;
}

export interface HostedApplicationParts {
  /** One tenant's storage ports; the application borrows them. */
  readonly storage: PostgresTenantStorage;
  readonly blobs: BlobStoragePort;
  readonly tenantId: string;
  readonly budgetCeiling: RunBudgetCeiling;
  readonly enqueueRun: (workspaceId: string, runId: string) => Promise<void>;
  /** The worker's extraction of live briefs; a live brief is left for the person without it. */
  readonly briefExtractions?: BriefExtractions;
  /** The worker's derivation of career profiles; a derivation start answers 503 without it. */
  readonly profileDerivations?: ProfileDerivations;
  /** The worker's critic pass on saved cover letters; a letter stands as drafted without it. */
  readonly materialReviews?: MaterialReviews;
  /** The worker's research runs; nothing is researched without it. */
  readonly researchRuns?: ResearchRuns;
  /** The worker's accomplishment ledger builds (#3522); the ledger routes are not served without it. */
  readonly ledgerBuilds?: Omit<AccomplishmentLedgers, "store">;
  /** Where a knowledge source version's bytes go in `blobs`. */
  readonly knowledgeLocation: (versionId: string) => string;
  readonly maxSourceBytes?: number;
  /** What the tenant's uploads and job sources are screened with; the rule screener when unset. */
  readonly screening?: ContentScreeningSetup;
  /** Lists public repositories on GitHub (#4200); repository facts are not served without it. */
  readonly repositoryReader?: Pick<GithubReader, "listRepositories">;
  /** Whether the worker checks those repositories daily for new work (#4213). */
  readonly repositoryWatch?: boolean;
  /** Whether the tenant sees repository facts before everyone does. */
  readonly repositoryPreview?: boolean;
  /** Whether people can import certifications from their own files (#4229), or see it early. */
  readonly certifications?: "on" | "preview";
  /** Queues the repository reads a workspace asked for (#4201). */
  readonly queueRepositoryReads?: (workspaceId: string) => Promise<void>;
}

/**
 * The API's application over one tenant's storage and blobs: the shared hosted driver with no
 * provider wiring, the tenant's knowledge intake and its one store. The server and the API's
 * Postgres tests both build it here.
 */
export function composeHostedApplication(
  parts: HostedApplicationParts,
): TenantApplication & { readonly budgetCeiling: RunBudgetCeiling } {
  const { storage, blobs, tenantId, budgetCeiling } = parts;
  const ports = hostedApplicationPorts({ storage, tenantId, blobs });
  const settings = withRunBudgetDefaults(ports.settings, budgetCeiling);
  const service = createApplicationService(
    createHostedApplicationDriver({ ...ports, settings, local: apiProviderOptions() }),
  );
  const knowledgeIntake = createHostedKnowledgeIntake({
    records: storage,
    blobs,
    storeId: hostedKnowledgeStoreId,
    locate: parts.knowledgeLocation,
    ...(parts.maxSourceBytes === undefined ? {} : { maxSourceBytes: parts.maxSourceBytes }),
  });
  return {
    service,
    workspaceRoot: (workspaceId) => hostedWorkspaceReference(tenantId, workspaceId),
    enqueueRun: parts.enqueueRun,
    ...(parts.briefExtractions === undefined ? {} : { briefExtractions: parts.briefExtractions }),
    ...(parts.profileDerivations === undefined
      ? {}
      : { profileDerivations: parts.profileDerivations }),
    ...(parts.materialReviews === undefined ? {} : { materialReviews: parts.materialReviews }),
    ...(parts.researchRuns === undefined ? {} : { researchRuns: parts.researchRuns }),
    ...(parts.ledgerBuilds === undefined
      ? {}
      : { accomplishmentLedgers: { ...parts.ledgerBuilds, store: storage.accomplishmentLedgers } }),
    budgetCeiling,
    monthUsage: storage.monthUsage,
    idempotency: createPostgresIdempotencyStore({ keys: storage.idempotencyKeys }),
    knowledgeIntake,
    sensitivityRules: createHostedSensitivityRules({
      records: storage,
      storeId: hostedKnowledgeStoreId,
    }),
    consents: storage.consentLedger,
    contentScreening: createHostedContentScreening({
      store: storage.contentScreening,
      tenantId,
      setup: parts.screening ?? rulesScreeningSetup(),
    }),
    recordArchives: openPostgresRecordArchives({ storage, tenantId, blobs }),
    readableExports: openPostgresReadableExports({ storage, tenantId, blobs }),
    workJournal: createWorkJournalService({ store: storage.workJournalNotes, tenantId }),
    workJournalProfile: createWorkJournalProfile({
      settings,
      profile: (root) =>
        repositoryProfilePorts({ service, root, ledgers: storage.accomplishmentLedgers }),
    }),
    preferenceSuggestions: createPreferenceSuggestions({
      storage: ports.storage,
      settings,
      service,
    }),
    factUsage: createFactUsageService(settings),
    ...(parts.certifications === undefined
      ? {}
      : {
          careerCertifications: {
            ...createCareerCertifications({
              settings,
              profile: (root) =>
                repositoryProfilePorts({ service, root, ledgers: storage.accomplishmentLedgers }),
              publish: repositorySourcePublisher({
                intake: knowledgeIntake,
                setEvidenceKind: async (knowledgeBaseId, sourceId) => {
                  await storage.appendCandidateKnowledgeSourceEvidenceKindOverride(
                    knowledgeBaseId,
                    sourceId,
                    { kind: "other", createdAt: new Date().toISOString() },
                  );
                },
                screener: createRuleContentScreener(),
                ...(parts.screening?.mode === "off"
                  ? {}
                  : { screenings: storage.contentScreening }),
              }),
            }),
            ...(parts.certifications === "preview" ? { preview: true as const } : {}),
          },
        }),
    ...(parts.repositoryReader === undefined
      ? {}
      : {
          careerRepositories: {
            ...createCareerRepositories({
              settings,
              evidence: (root) =>
                careerRepositoryEvidence({ service, intake: knowledgeIntake }, root),
              reader: parts.repositoryReader,
            }),
            watched: parts.repositoryWatch === true,
            ...(parts.repositoryPreview === true ? { preview: true as const } : {}),
            queueReads: parts.queueRepositoryReads ?? (async () => undefined),
            removeFacts: (root, name) =>
              removeRepositoryFacts(
                {
                  settings,
                  profile: repositoryProfilePorts({
                    service,
                    root,
                    ledgers: storage.accomplishmentLedgers,
                  }),
                },
                root,
                name,
              ),
          },
        }),
    factSuggestions: storage.factSuggestions,
    writingSamples: createWritingSamplesService(settings),
    sourceEvidenceKinds: storage,
    applicationMaterialDrafts: storage.savedApplicationMaterial,
    researchBriefs: storage.researchBriefs,
    careerInterview: {
      sessions: storage.careerInterviewSessions,
      calls: storage,
      allowProviderData: parts.screening?.allowProviderData ?? false,
      ...(parts.screening?.claudeRoute === undefined ? {} : { route: parts.screening.claudeRoute }),
    },
    knowledgeStore: {
      id: hostedKnowledgeStoreId,
      reference: hostedKnowledgeStoreReference(tenantId, hostedKnowledgeStoreId),
    },
  };
}

/** The operator's reach into any organisation: its plan, its credit ledger and its keys. */
export function hostedOperatorFor(tenancy: PostgresTenancy): OperatorTenantFor {
  return (organisationId) => {
    const storage = tenancy.forTenant(organisationId);
    return {
      plans: storage.organisationPlans,
      ledger: storage.creditLedger,
      idempotency: createPostgresIdempotencyStore({ keys: storage.idempotencyKeys }),
    };
  };
}

/** The organisation's plan entitlements and credit ledger, which a run start is checked against. */
export function hostedEntitlementsFor(
  tenancy: PostgresTenancy,
  spendPoolUsd?: number,
): TenantEntitlementsFor {
  return (tenantId) => {
    const storage = tenancy.forTenant(tenantId);
    return {
      entitlements: storage.organisationPlans.currentEntitlements,
      assignment: storage.organisationPlans.currentPlanAssignment,
      ledger: storage.creditLedger,
      modelCalls: storage.modelCalls,
      prepareCalls: storage.prepareCalls,
      ...(spendPoolUsd === undefined
        ? {}
        : { spendPool: { limitUsd: spendPoolUsd, pool: storage.spendPool } }),
    };
  };
}

/** The deployment's features that may reach only some organisations. */
export interface HostedFeatures {
  readonly certifications?: FeatureReach;
  readonly repositoryFacts?: FeatureReach;
  readonly repositoryWatch?: boolean;
  readonly repositoryReader?: HostedApplicationParts["repositoryReader"];
}

/** What one tenant gets of them; a feature that does not reach it is left out, so it answers off. */
export function tenantFeatures(
  features: HostedFeatures,
  tenantId: string,
): Pick<
  HostedApplicationParts,
  "certifications" | "repositoryReader" | "repositoryWatch" | "repositoryPreview"
> {
  const certifications = featureFor(features.certifications, tenantId);
  const repositories = featureFor(features.repositoryFacts, tenantId);
  return {
    ...(certifications === "off" ? {} : { certifications }),
    ...(repositories === "off" || features.repositoryReader === undefined
      ? {}
      : {
          repositoryReader: features.repositoryReader,
          repositoryWatch: features.repositoryWatch === true,
          repositoryPreview: repositories === "preview",
        }),
  };
}

/**
 * Opens what every tenant's application shares: one Postgres pool, one run queue and one blob
 * backend, a Cloud Storage bucket or a self-hosted directory (ADR 0011, D3 and D15). Each tenant's
 * application is composed on its first request over the pool set to that tenant and the files
 * under that tenant's prefix. Credentials come from the runtime: the database URL from a secret
 * and Cloud Storage from the service account, or the emulator on the dev stack. It holds no
 * provider credential: only the worker calls models.
 */
export async function openHostedTenants(
  config: HostedStorageConfig,
  budgetCeiling: RunBudgetCeiling,
  worker: { readonly wake: WakeWorker; readonly onWakeError: (error: unknown) => void } = {
    wake: noWake,
    onWakeError: () => undefined,
  },
  screening: ContentScreeningSetup = rulesScreeningSetup(),
  features: HostedFeatures = {},
): Promise<HostedTenants> {
  const tenancy = await openPostgresTenancy({
    connectionString: config.databaseUrl,
    schema: config.databaseSchema,
    maxConnections: config.databasePoolSize,
  });
  try {
    const queue = await openRunQueue({
      connectionString: config.databaseUrl,
      schema: config.queueSchema,
      maxConnections: config.queuePoolSize,
    });
    const blobs = openTenantBlobs(config.blobs);
    return {
      tenants: {
        budgetCeiling,
        ...(config.tenantId === undefined ? {} : { ownerTenantId: config.tenantId }),
        ...(config.maxSourceBytes === undefined ? {} : { maxSourceBytes: config.maxSourceBytes }),
        recordAccessFor: (tenantId) => tenancy.forTenant(tenantId).candidateRecords,
        knowledgeOwnersFor: (tenantId) => tenancy.forTenant(tenantId).knowledgeBaseOwners,
        agentTokensFor: (tenantId) => tenancy.forTenant(tenantId).agentTokens,
        agentConnectionCapsFor: (tenantId) => tenancy.forTenant(tenantId).agentConnectionCaps,
        runSpansFor: (tenantId) => tenancy.forTenant(tenantId).runSpans,
        workspaceActivityFor: (tenantId) => tenancy.forTenant(tenantId).workspaceActivity,
        creditPurchasesFor: (tenantId) => tenancy.forTenant(tenantId).creditPurchases,
        reviewSharesFor: (tenantId) => tenancy.forTenant(tenantId).reviewShares,
        recordNamesFor: (tenantId) => tenancy.forTenant(tenantId).recordNames,
        erasureFor: (tenantId) => ({
          records: tenancy.forTenant(tenantId).recordErasure,
          blobs: blobs.erasureFor(tenantId),
          organisation: tenancy.forTenant(tenantId).organisationErasure,
          objectPrefix: blobs.prefixFor(tenantId),
        }),
        operatorFor: hostedOperatorFor(tenancy),
        entitlementsFor: hostedEntitlementsFor(tenancy, config.spendPoolUsd),
        applicationFor: (tenantId) =>
          composeHostedApplication({
            storage: tenancy.forTenant(tenantId),
            blobs: blobs.storageFor(tenantId),
            tenantId,
            budgetCeiling,
            ...tenantFeatures(features, tenantId),
            queueRepositoryReads: async (workspaceId) => {
              // Queued, then the worker woken as for a run; a wake failure only delays it.
              const queued = await queue.enqueueRepositoryReads({ tenantId, workspaceId });
              if (queued) await worker.wake().catch(worker.onWakeError);
            },
            enqueueRun: enqueueThenWake(
              (workspaceId, runId) => {
                const requestId = currentRequestId();
                const traceparent = currentTraceparent();
                return queue.enqueue({
                  tenantId,
                  workspaceId,
                  runId,
                  ...(requestId === undefined ? {} : { requestId }),
                  ...(traceparent === undefined ? {} : { traceparent }),
                });
              },
              worker.wake,
              worker.onWakeError,
            ),
            briefExtractions: {
              // Queued, then the worker woken as for a run; a wake failure only delays it.
              queue: async (job) => {
                await queue.enqueueBriefExtraction({ tenantId, ...job });
                await worker.wake().catch(worker.onWakeError);
                return true;
              },
              state: (version) => queue.briefExtractionState({ tenantId, ...version }),
            },
            profileDerivations: {
              // Queued, then the worker woken as for a run; a wake failure only delays it.
              queue: async (job) => {
                const queued = await queue.enqueueProfileDerivation({ tenantId, ...job });
                if (queued) await worker.wake().catch(worker.onWakeError);
                return queued;
              },
              state: (address) => queue.profileDerivationState({ tenantId, ...address }),
              cancel: (address) => queue.cancelProfileDerivation({ tenantId, ...address }),
            },
            materialReviews: {
              // Queued, then the worker woken as for a run; a wake failure only delays it.
              queue: async (job) => {
                const queued = await queue.enqueueMaterialReview({ tenantId, ...job });
                if (queued) await worker.wake().catch(worker.onWakeError);
                return queued;
              },
              state: (address) => queue.materialReviewState({ tenantId, ...address }),
            },
            researchRuns: {
              // Queued, then the worker woken as for a run; a wake failure only delays it.
              queue: async (address) => {
                const queued = await queue.enqueueResearch({ tenantId, ...address });
                if (queued) await worker.wake().catch(worker.onWakeError);
                return queued ? "queued" : "waiting";
              },
              state: (address) => queue.researchState({ tenantId, ...address }),
            },
            ledgerBuilds: {
              // Queued, then the worker woken as for a run; a wake failure only delays it.
              queue: async (address) => {
                const queued = await queue.enqueueLedgerBuild({ tenantId, ...address });
                if (queued) await worker.wake().catch(worker.onWakeError);
                return queued;
              },
              state: (address) => queue.ledgerBuildState({ tenantId, ...address }),
            },
            knowledgeLocation: (versionId) => hostedKnowledgeLocation(tenantId, versionId),
            screening,
            ...(config.maxSourceBytes === undefined
              ? {}
              : { maxSourceBytes: config.maxSourceBytes }),
          }),
      },
      close: async () => {
        await queue.close();
        await tenancy.close();
      },
    };
  } catch (error) {
    await tenancy.close();
    throw error;
  }
}
