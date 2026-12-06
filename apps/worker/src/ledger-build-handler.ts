import {
  type ApplicationService,
  accomplishmentLedgerProfileNotReviewedMessage,
  newestReviewedProfile,
} from "@draft-loop/application";
import type {
  LedgerBuildJob,
  LedgerBuildJobHandler,
  LedgerBuildJobOutcome,
} from "@draft-loop/run-queue";

import { currentJobUsage } from "./model-call-log.js";

export interface LedgerBuildHandlerOptions {
  /** The application over the job's tenant: each job names its own (ADR 0011, D3). */
  readonly serviceFor: (
    job: LedgerBuildJob,
  ) => Pick<
    ApplicationService,
    "buildAccomplishmentLedger" | "listCanonicalCandidateProfileVersions"
  >;
  /** The driver's reference for the job's workspace, as the API resolves it. */
  readonly workspaceRoot: (job: LedgerBuildJob) => string;
  /** Whether profile evidence may go to the author's company, from the deployment's policy. */
  readonly allowProviderData: boolean;
  /** In sign-in deployments, the record's current consent, checked as each job is claimed. */
  readonly consentFor?: (job: LedgerBuildJob) => Promise<boolean>;
  /** Whether the job's candidate record is erased or being erased, checked before anything else. */
  readonly recordErased?: (job: LedgerBuildJob) => Promise<boolean>;
  /** Whether the operator paused metered model calls; read as each job is claimed. */
  readonly modelCallsPaused?: () => Promise<boolean>;
  /** Ids, the outcome's word and what the calls used: never ledger content. */
  readonly onOutcome?: (
    job: LedgerBuildJob,
    outcome: LedgerBuildJobOutcome,
    detail: { readonly entries?: number; readonly calls?: number; readonly estimatedUsd?: number },
  ) => void;
  /** What the job's model calls used so far; the worker's meter by default. */
  readonly usage?: () =>
    | { readonly calls: number; readonly estimatedUsd: number | null }
    | undefined;
}

/**
 * Builds one queued profile version's accomplishment ledger (#3520). The erasure, consent and
 * pause checks run first, then a job for a version that is no longer the newest reviewed one
 * ends as `superseded`: that version's own job builds it. A version that already has a ledger is
 * `kept` with no model call. A provider failure throws, and the queue retries it once; runs go on
 * without a ledger meanwhile.
 */
export function createLedgerBuildHandler(
  options: LedgerBuildHandlerOptions,
): LedgerBuildJobHandler {
  const usage = options.usage ?? currentJobUsage;
  const build = async (
    job: LedgerBuildJob,
  ): Promise<{ outcome: LedgerBuildJobOutcome; entries?: number }> => {
    if (options.recordErased !== undefined && (await options.recordErased(job))) {
      return { outcome: "record-erased" };
    }
    if (options.consentFor !== undefined && !(await options.consentFor(job))) {
      return { outcome: "consent-required" };
    }
    if (options.modelCallsPaused !== undefined && (await options.modelCallsPaused())) {
      return { outcome: "paused" };
    }
    const service = options.serviceFor(job);
    if (service.buildAccomplishmentLedger === undefined) return { outcome: "unavailable" };
    const root = options.workspaceRoot(job);
    const newest = newestReviewedProfile(
      await service.listCanonicalCandidateProfileVersions({ root, profileId: job.profileId }),
      job.profileId,
    );
    if (newest === undefined) return { outcome: "not-reviewed" };
    if (newest.profile.version !== job.profileVersion) return { outcome: "superseded" };
    try {
      const result = await service.buildAccomplishmentLedger({
        root,
        profileId: job.profileId,
        allowProviderData: options.allowProviderData,
      });
      return {
        outcome: result.built ? "built" : "kept",
        entries: result.ledger.entries.length,
      };
    } catch (error) {
      // A draft saved over the reviewed version between the read and the build.
      if (
        error instanceof Error &&
        error.message === accomplishmentLedgerProfileNotReviewedMessage
      ) {
        return { outcome: "not-reviewed" };
      }
      throw error;
    }
  };
  return async (job) => {
    const { outcome, entries } = await build(job);
    const used = usage();
    options.onOutcome?.(job, outcome, {
      ...(entries === undefined ? {} : { entries }),
      ...(used === undefined ? {} : { calls: used.calls }),
      ...(used?.estimatedUsd == null ? {} : { estimatedUsd: used.estimatedUsd }),
    });
    return outcome;
  };
}
