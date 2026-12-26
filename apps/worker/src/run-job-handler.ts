import {
  type ApplicationService,
  type RunBudgetCeiling,
  reachedQualityState,
  runBudgetCeilingViolation,
  runQuality,
  runQualitySpanAttributes,
} from "@draft-loop/application";
import type { RunCriticFallback } from "@draft-loop/application/critic-fallback";
import type { RunSpanRecorder } from "@draft-loop/application/run-span-recorder";
import {
  automaticRetryTime,
  budgetBeforeContinuation,
  type DraftContinuationOffer,
  defaultAutomaticRetryDelays,
  type RunSnapshot,
  type RunState,
  retriesAutomatically,
  stoppedWithoutDraft,
} from "@draft-loop/orchestrator";
import type { RunJob, RunJobHandler } from "@draft-loop/run-queue";
import { type MemorySample, withMemorySamples } from "./memory-sampler.js";
import type { RunCredits } from "./run-credit-settlement.js";

/** What one job did with its run; ids and this word are all the worker logs. */
export type RunJobOutcome =
  /** No such run in the workspace, as after a deletion. */
  | "missing"
  /** The run's candidate record is erased or being erased: the job ends without a provider call. */
  | "record-erased"
  /** The person paused the run; their resume queues it again. */
  | "held"
  /** Nothing to execute: the run awaits the person, or is finished. */
  | "settled"
  /** A usage or rate limit stopped the run; it is queued again for when the limit allows. */
  | "rescheduled"
  /** The run's saved budget is above the deployment's ceiling, so it is not executed. */
  | "over-ceiling"
  /**
   * The record's current provider transmission consent does not cover the run's providers, as
   * after a withdrawal: the run is paused without a provider call, and a resume after a new grant
   * queues it again.
   */
  | "consent-required"
  /**
   * Material the run would send is quarantined by injection screening and not released, as when
   * it was flagged after the run was queued: the run is paused without a provider call, and a
   * resume after a release queues it again.
   */
  | "material-quarantined"
  /**
   * The run's credit reservation was refunded because it ended without a draft: it is not
   * executed again, so a replayed job cannot turn it into a free run.
   */
  | "credits-closed"
  /** The run advanced as far as it could without the person. */
  | "advanced";

/**
 * One piece of a run's material that is quarantined, content-free: which kind of source, the
 * stored result that a release names, and the closed signal codes. Never the text. Material with
 * no stored result while screening is on has no `resultId` and the signal `unscreened`.
 */
export interface QuarantinedRunInput {
  readonly kind: "job-source" | "knowledge-source-version";
  readonly resultId?: string;
  readonly signals: readonly string[];
}

/** The application calls a job needs; `lifecycle` pauses a run held for consent or quarantine. */
export type RunJobService = Pick<ApplicationService, "status" | "resume"> &
  Partial<Pick<ApplicationService, "lifecycle">>;

export interface RunJobHandlerOptions {
  /** The application over the job's tenant: each job names its own (ADR 0011, D3). */
  readonly serviceFor: (job: RunJob) => RunJobService;
  /** The driver's reference for the job's workspace, as the API resolves it. */
  readonly workspaceRoot: (job: RunJob) => string;
  /**
   * Whether the run may send its approved material to the providers. The composition root decides
   * it from the deployment's consent policy; the worker never assumes it.
   */
  readonly allowProviderData: boolean;
  /**
   * The deployment's limit per run. A run saved before the ceiling was lowered keeps its budget,
   * so the worker checks it again before executing.
   */
  readonly budgetCeiling: RunBudgetCeiling;
  /**
   * In sign-in deployments, whether the job's candidate record's current provider transmission
   * consent covers its workspace's providers, checked again as each job is claimed so that a
   * withdrawal stops queued work. Unset in owner-token deployments, where `allowProviderData`
   * alone decides; it stays a ceiling above consent either way.
   */
  readonly consentFor?: (job: RunJob) => Promise<boolean>;
  /**
   * The run's material that injection screening quarantined and nobody released, checked again as
   * each job is claimed so that material flagged after queueing never reaches a provider. Unset,
   * the worker does not check. The run is paused, as for consent, until a release lets it resume.
   */
  readonly quarantinedFor?: (job: RunJob) => Promise<readonly QuarantinedRunInput[]>;
  /** Called when a job paused its run for quarantined material, with what was quarantined. */
  readonly onQuarantined?: (job: RunJob, quarantined: readonly QuarantinedRunInput[]) => void;
  /**
   * Whether the job's candidate record is erased or being erased, checked before anything else so
   * a job queued before the erasure ends quietly. Unset, the worker does not check.
   */
  readonly recordErased?: (job: RunJob) => Promise<boolean>;
  /**
   * The run's credit reservation (ADR 0011, D13): checked as each job is claimed, and settled or
   * refunded after each job that leaves the run in a final state. Unset, the worker meters nothing.
   */
  readonly credits?: RunCredits;
  /**
   * Records the job's content-free run spans (#2686), so a failed run can be diagnosed afterwards.
   * Unset, the worker records none. A recorder never fails or delays the run's outcome.
   */
  readonly spansFor?: (job: RunJob) => RunSpanRecorder;
  /**
   * The deployment's fallback critic for the job's run (#3131), used only after a provider error
   * the run cannot wait out and when the record's consent covers its company. Unset, none.
   */
  readonly criticFallbackFor?: (job: RunJob) => RunCriticFallback | undefined;
  /**
   * What the job's run may use past its limit, once, to reach its first draft (#4139). Unset, a
   * run that hits its limit without a draft ends there.
   */
  readonly draftContinuationFor?: (job: RunJob) => DraftContinuationOffer | undefined;
  /** How long to wait when a usage limit names no reset time. Defaults to 15 minutes. */
  readonly usageLimitRetryMs?: number;
  /** The least wait after a rate limit, which can outlast the provider's hint. Defaults to 1 minute. */
  readonly rateLimitRetryMs?: number;
  /** The least wait after any other retryable failure. Defaults to 10 seconds. */
  readonly failureRetryMs?: number;
  readonly now?: () => Date;
  /** Called every 30 s while a job runs and once when it ends, with the worker's memory. */
  readonly onMemory?: (job: RunJob, sample: MemorySample, final: boolean) => void;
  /** Called after each job with what it did and the run as it last and first read it, if it exists. */
  readonly onOutcome?: (
    job: RunJob,
    outcome: RunJobOutcome,
    run?: RunSnapshot,
    before?: RunSnapshot,
  ) => void;
}

/** States a resume can move forward without the person. */
const executableStates: ReadonlySet<RunState> = new Set([
  "collecting",
  "ingesting",
  "drafting",
  "reviewing",
  "revising",
  "provider-error",
]);

const defaultUsageLimitRetryMs = 15 * 60 * 1000;

function pausedForUsageLimit(snapshot: RunSnapshot): boolean {
  return snapshot.state === "paused" && snapshot.lastError?.code === "usage-limit";
}

/**
 * Drives one queued run through `ApplicationService`, as the desktop's background resume does. A
 * job can arrive twice or after the run moved on, so it reads the run first and does only what its
 * state allows. The run resumes from its last saved step, so a retry after a crash repeats at most
 * the step that was interrupted.
 */
export function createRunJobHandler(options: RunJobHandlerOptions): RunJobHandler {
  const now = options.now ?? (() => new Date());
  const retryMs = options.usageLimitRetryMs ?? defaultUsageLimitRetryMs;
  const retryDelays = {
    rateLimitMs: options.rateLimitRetryMs ?? defaultAutomaticRetryDelays.rateLimitMs,
    failureMs: options.failureRetryMs ?? defaultAutomaticRetryDelays.failureMs,
  };

  /** When the limit resets, or a fixed wait when it names no time or a time already past. */
  const resumeTime = (snapshot: RunSnapshot): Date => {
    const resetsAt = Date.parse(snapshot.lastError?.usageLimitResetsAt ?? "");
    const current = now().getTime();
    return new Date(Number.isNaN(resetsAt) || resetsAt <= current ? current + retryMs : resetsAt);
  };

  /**
   * The later of the provider's retry time and a fixed wait: a per-minute token limit can refuse a
   * retry the provider's short hint allows, and resume does nothing before the retry time. The
   * review screen names the same time from the shared rule.
   */
  const retryTime = (snapshot: RunSnapshot): Date =>
    automaticRetryTime(snapshot, now(), retryDelays);

  const run = async (
    job: RunJob,
    requeue: (startAfter: Date) => Promise<void>,
    seen: (snapshot: RunSnapshot) => void,
  ): Promise<RunJobOutcome> => {
    if (options.recordErased !== undefined && (await options.recordErased(job))) {
      return "record-erased";
    }
    if (options.credits !== undefined && (await options.credits.refunded(job))) {
      return "credits-closed";
    }
    const service = options.serviceFor(job);
    const root = options.workspaceRoot(job);
    const snapshot = await service.status({ root, runId: job.runId });
    if (snapshot === undefined) return "missing";
    seen(snapshot);
    // A run that reached its limit before its first draft is over: nothing is left to finish.
    if (stoppedWithoutDraft(snapshot)) return "settled";
    if (snapshot.state === "budget-exhausted") {
      // An earlier job stopped between the budget stop and the move to approval (#3639). Resuming
      // only finishes that move: no step runs and nothing reaches a provider.
      seen(
        await service.resume({
          root,
          runId: job.runId,
          allowProviderData: options.allowProviderData,
        }),
      );
      return "advanced";
    }
    if (snapshot.state === "paused") {
      if (!pausedForUsageLimit(snapshot)) return "held";
      // A queued resumption arrives at the reset time; an earlier job waits for it.
      const resetsAt = Date.parse(snapshot.lastError?.usageLimitResetsAt ?? "");
      if (resetsAt > now().getTime()) {
        await requeue(new Date(resetsAt));
        return "rescheduled";
      }
    } else if (!executableStates.has(snapshot.state)) {
      return "settled";
    }
    if (
      runBudgetCeilingViolation(budgetBeforeContinuation(snapshot), options.budgetCeiling) !==
      undefined
    ) {
      return "over-ceiling";
    }
    /** Pauses an active run, so its resume is the person's; a run already waiting stays as it is. */
    const hold = async (reason: string): Promise<void> => {
      if (snapshot.state === "paused" || snapshot.state === "provider-error") return;
      if (service.lifecycle === undefined) {
        throw new Error(`Holding a run for ${reason} needs the lifecycle call.`);
      }
      seen(await service.lifecycle({ root, runId: job.runId, action: "pause" }));
    };
    if (options.consentFor !== undefined && !(await options.consentFor(job))) {
      await hold("consent");
      return "consent-required";
    }
    const quarantined = (await options.quarantinedFor?.(job)) ?? [];
    if (quarantined.length > 0) {
      await hold("quarantined material");
      options.onQuarantined?.(job, quarantined);
      return "material-quarantined";
    }
    const spans = options.spansFor?.(job);
    const criticFallback = options.criticFallbackFor?.(job);
    const draftContinuation = options.draftContinuationFor?.(job);
    let advanced: RunSnapshot;
    try {
      advanced = await service.resume({
        root,
        runId: job.runId,
        allowProviderData: options.allowProviderData,
        ...(spans === undefined ? {} : { tracer: spans.tracer }),
        ...(criticFallback === undefined ? {} : { criticFallback }),
        ...(draftContinuation === undefined ? {} : { draftContinuation }),
      });
      // The critic's verdict as the run's online evaluation (#3240), once per arrival at review.
      // Like every span, it must never fail the run.
      if (spans !== undefined && reachedQualityState(advanced, snapshot)) {
        try {
          spans.tracer
            .startSpan("evaluate_run", runQualitySpanAttributes(runQuality(advanced)))
            .end("ok");
        } catch {
          // An unreadable snapshot leaves the run without its quality span, nothing more.
        }
      }
    } finally {
      // Also after a throw: the spans of a failed step are the ones worth reading.
      await spans?.flush();
    }
    seen(advanced);
    if (pausedForUsageLimit(advanced)) {
      await requeue(resumeTime(advanced));
      return "rescheduled";
    }
    if (retriesAutomatically(advanced)) {
      await requeue(retryTime(advanced));
      return "rescheduled";
    }
    return "advanced";
  };

  return async (job, control) => {
    let first: RunSnapshot | undefined;
    let last: RunSnapshot | undefined;
    const tracked = () =>
      run(job, control.requeue, (snapshot) => {
        first ??= snapshot;
        last = snapshot;
      });
    const { onMemory } = options;
    const outcome =
      onMemory === undefined
        ? await tracked()
        : await withMemorySamples(tracked, (sample, final) => onMemory(job, sample, final));
    options.onOutcome?.(job, outcome, last, first);
    // After the job's own log line; a failure here fails the job, and its retry closes the
    // reservation, since the ledger acts once.
    await options.credits?.afterJob(job, outcome, last);
  };
}
