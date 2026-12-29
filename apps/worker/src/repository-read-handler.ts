import type { ApplicationService } from "@draft-loop/application";
import {
  createHostedKnowledgeIntake,
  type LocalApplicationDriverOptions,
} from "@draft-loop/application";
import {
  hostedKnowledgeLocation,
  hostedKnowledgeStoreId,
} from "@draft-loop/application/hosted-knowledge-location";
import {
  type RepositoryFactCall,
  repositoryFactExtractor,
  repositoryProfilePorts,
  repositorySourcePublisher,
} from "@draft-loop/application/repository-fact-ports";
import {
  type RepositoryReadDependencies,
  type RepositoryReadResult,
  readRequestedRepositories,
} from "@draft-loop/application/repository-fact-reading";
import { createRuleContentScreener } from "@draft-loop/ingestion/content-screening-rules";
import type { GithubReader } from "@draft-loop/ingestion/github-repository";
import type { RepositoryReadJob, RepositoryReadJobHandler } from "@draft-loop/run-queue";
import type { BlobStoragePort } from "@draft-loop/storage";
import type { PostgresTenancy } from "@draft-loop/storage-postgres";

export interface RepositoryReadHandlerOptions {
  /** One read's ports over the job's tenant; scripted fakes in tests. */
  readonly dependenciesFor: (job: RepositoryReadJob) => RepositoryReadDependencies;
  readonly workspaceRoot: (job: RepositoryReadJob) => string;
  /** Whether the job's candidate record is erased or being erased, checked before anything else. */
  readonly recordErased?: (job: RepositoryReadJob) => Promise<boolean>;
  /** Whether the feature reaches the job's organisation; every organisation when unset. */
  readonly reaches?: (tenantId: string) => boolean;
  /** Ids, counts, cost and the outcome's word: never a repository's name or a fact. */
  readonly onRead?: (job: RepositoryReadJob, result: RepositoryReadResult) => void;
}

/** Makes the repository reads a workspace asked for (#4201), one after the other. */
export function createRepositoryReadHandler(
  options: RepositoryReadHandlerOptions,
): RepositoryReadJobHandler {
  return async (job) => {
    // Queued before the organisation left the preview: nothing is read or paid for.
    if (options.reaches?.(job.tenantId) === false) return;
    if (options.recordErased !== undefined && (await options.recordErased(job))) return;
    await readRequestedRepositories(
      options.dependenciesFor(job),
      options.workspaceRoot(job),
      (_name, result) => options.onRead?.(job, result),
    );
  };
}

export interface HostedRepositoryReadsOptions {
  readonly tenancy: Pick<PostgresTenancy, "forTenant">;
  readonly blobsFor: (tenantId: string) => BlobStoragePort;
  readonly serviceFor: (tenantId: string) => ApplicationService;
  readonly workspaceRoot: (job: RepositoryReadJob) => string;
  readonly reader: GithubReader;
  readonly allowProviderData: boolean;
  readonly requireScreening: boolean;
  readonly local?: LocalApplicationDriverOptions;
  readonly modelCallsPaused: () => Promise<boolean>;
  /** In sign-in deployments, whether the record's consent names the reading model's company. */
  readonly consentFor?: (job: RepositoryReadJob) => Promise<boolean>;
  readonly onCall?: (job: RepositoryReadJob, call: RepositoryFactCall) => void;
  readonly onError?: (job: RepositoryReadJob, error: unknown) => void;
}

/** One tenant's ports for a read: its settings, evidence, profile and the deployment's routes. */
export function hostedRepositoryReads(
  options: HostedRepositoryReadsOptions,
): (job: RepositoryReadJob) => RepositoryReadDependencies {
  return (job) => {
    const storage = options.tenancy.forTenant(job.tenantId);
    return {
      settings: storage.workspaceSettings,
      reader: options.reader,
      profile: repositoryProfilePorts({
        service: options.serviceFor(job.tenantId),
        root: options.workspaceRoot(job),
        ledgers: storage.accomplishmentLedgers,
      }),
      publish: repositorySourcePublisher({
        intake: createHostedKnowledgeIntake({
          records: storage,
          blobs: options.blobsFor(job.tenantId),
          storeId: hostedKnowledgeStoreId,
          locate: (versionId) => hostedKnowledgeLocation(job.tenantId, versionId),
        }),
        setEvidenceKind: async (knowledgeBaseId, sourceId) => {
          await storage.appendCandidateKnowledgeSourceEvidenceKindOverride(
            knowledgeBaseId,
            sourceId,
            { kind: "project", createdAt: new Date().toISOString() },
          );
        },
        screener: createRuleContentScreener(),
        ...(options.requireScreening ? { screenings: storage.contentScreening } : {}),
      }),
      ...repositoryFactExtractor({
        allowProviderData: options.allowProviderData,
        ...(options.local === undefined ? {} : { local: options.local }),
        onCall: (call) => options.onCall?.(job, call),
      }),
      refusal: async () => {
        if (!options.allowProviderData || (await options.modelCallsPaused())) return "paused";
        if (options.consentFor !== undefined && !(await options.consentFor(job))) {
          return "consent-required";
        }
        return undefined;
      },
      onError: (error) => options.onError?.(job, error),
    };
  };
}
