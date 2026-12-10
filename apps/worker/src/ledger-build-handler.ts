import {
  type AccomplishmentLedgerBuildPlan,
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
    detail: {
      readonly entries?: number;
      /** Subjects whose first call listed no entry: a count, never which. */
      readonly emptySubjects?: number;
      /** The same empty subjects counted by the reason the model gave (#3734), never which. */
      readonly emptySubjectReasons?: Readonly<Record<string, number>>;
      readonly calls?: number;
      readonly estimatedUsd?: number;
    },
  ) => void;
  /** What the job's model calls used so far; the worker's meter by default. */
  readonly usage?: () =>
    | { readonly calls: number; readonly estimatedUsd: number | null }
    | undefined;
  /**
   * The most one build may spend, in US dollars (#3626). Checked between the build's calls with
   * the pause, so a large profile or a pause stops the build before its next call; 0 refuses
   * every build. Unset, builds are not capped.
   */
  readonly spendCapUsd?: number;
  /** How often the cap and the pause are checked while a build runs; 2 seconds by default. */
  readonly checkIntervalMs?: number;
  /** The build's size and price before its first call: counts only, never content. */
  readonly onPlan?: (
    job: LedgerBuildJob,
    plan: AccomplishmentLedgerBuildPlan & { readonly estimatedUsd: number },
  ) => void;
}

/**
 * A ceiling on what a build costs, from its size, at the dearest rates the ledger may use
 * (Claude Sonnet: cache write $2.50, cache read $0.10, output $10 per million tokens). Three
 * characters a token and 1,000 output tokens a call keep it on the high side.
 */
export function estimateLedgerBuildUsd(plan: AccomplishmentLedgerBuildPlan): number {
  if (plan.calls === 0) return 0;
  const repeatedTokens = plan.repeatedInputCharacters / 3;
  const usd =
    (repeatedTokens * 2.5 + (plan.calls - 1) * repeatedTokens * 0.1 + plan.calls * 1_000 * 10) /
    1_000_000;
  return Math.round(usd * 100) / 100;
}

/** Why a running build was stopped before its next call. */
type StopReason = "over-limit" | "paused";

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
  ): Promise<{
    outcome: LedgerBuildJobOutcome;
    entries?: number;
    emptySubjects?: number;
    emptySubjectReasons?: Record<string, number>;
  }> => {
    if (options.recordErased !== undefined && (await options.recordErased(job))) {
      return { outcome: "record-erased" };
    }
    if (options.consentFor !== undefined && !(await options.consentFor(job))) {
      return { outcome: "consent-required" };
    }
    // A paused build still reads its size, so an operator can price it with no model call.
    const pausedAtClaim =
      options.modelCallsPaused !== undefined && (await options.modelCallsPaused());
    if (options.spendCapUsd !== undefined && options.spendCapUsd <= 0) {
      return { outcome: "over-limit" };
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
    const controller = new AbortController();
    let stopped: StopReason | undefined;
    const stop = (reason: StopReason) => {
      if (stopped !== undefined) return;
      stopped = reason;
      controller.abort(new Error(`ledger build stopped: ${reason}`));
    };
    const check = async () => {
      const spent = usage()?.estimatedUsd;
      if (options.spendCapUsd !== undefined && spent != null && spent >= options.spendCapUsd) {
        stop("over-limit");
      } else if (options.modelCallsPaused !== undefined && (await options.modelCallsPaused())) {
        stop("paused");
      }
    };
    const timer = setInterval(() => {
      void check().catch(() => undefined);
    }, options.checkIntervalMs ?? 2_000);
    try {
      const result = await service.buildAccomplishmentLedger({
        root,
        profileId: job.profileId,
        allowProviderData: options.allowProviderData,
        ...(job.extend === true ? { extend: true } : {}),
        signal: controller.signal,
        onPlan: (plan) => {
          const estimatedUsd = estimateLedgerBuildUsd(plan);
          options.onPlan?.(job, { ...plan, estimatedUsd });
          if (pausedAtClaim) stop("paused");
          else if (options.spendCapUsd !== undefined && estimatedUsd > options.spendCapUsd) {
            // It would stop partway and save nothing: refuse before the first call instead.
            stop("over-limit");
          }
        },
      });
      return {
        outcome: result.built ? "built" : "kept",
        entries: result.ledger.entries.length,
        ...(result.notes === undefined
          ? {}
          : {
              emptySubjects: result.notes.emptySubjects,
              emptySubjectReasons: countReasons(result.notes.emptySubjectReasons),
            }),
      };
    } catch (error) {
      // Stopped on purpose: a settled outcome, so the queue does not retry and spend again.
      if (stopped !== undefined) return { outcome: stopped };
      // A draft saved over the reviewed version between the read and the build.
      if (
        error instanceof Error &&
        error.message === accomplishmentLedgerProfileNotReviewedMessage
      ) {
        return { outcome: "not-reviewed" };
      }
      throw error;
    } finally {
      clearInterval(timer);
    }
  };
  return async (job) => {
    const { outcome, entries, emptySubjects, emptySubjectReasons } = await build(job);
    const used = usage();
    options.onOutcome?.(job, outcome, {
      ...(entries === undefined ? {} : { entries }),
      ...(emptySubjects === undefined ? {} : { emptySubjects }),
      ...(emptySubjectReasons === undefined ? {} : { emptySubjectReasons }),
      ...(used === undefined ? {} : { calls: used.calls }),
      ...(used?.estimatedUsd == null ? {} : { estimatedUsd: used.estimatedUsd }),
    });
    return outcome;
  };
}

/** Empty subjects counted by reason: the log says how many and why, never which subject. */
function countReasons(reasons: readonly { readonly reason: string }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { reason } of reasons) counts[reason] = (counts[reason] ?? 0) + 1;
  return counts;
}

/** The per-build cap when the deployment sets none (#3626), in US dollars. */
export const defaultLedgerBuildSpendCapUsd = 2;

/**
 * The deployment's per-build cap from `DRAFT_LOOP_LEDGER_BUILD_CAP_USD`: a number of dollars, 0
 * to refuse every build. Unset or unreadable, the default cap applies, never no cap.
 */
export function ledgerBuildSpendCapUsd(env: Readonly<Record<string, string | undefined>>): number {
  const raw = env.DRAFT_LOOP_LEDGER_BUILD_CAP_USD?.trim();
  if (raw === undefined || raw === "") return defaultLedgerBuildSpendCapUsd;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : defaultLedgerBuildSpendCapUsd;
}
