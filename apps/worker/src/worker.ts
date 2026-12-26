import {
  type RunWorker,
  type RunWorkerOptions,
  type StopRunWorkerOptions,
  startRunWorker,
} from "@draft-loop/run-queue";

import {
  type BriefExtractionHandlerOptions,
  createBriefExtractionHandler,
} from "./brief-extraction-handler.js";
import {
  createLedgerBuildHandler,
  type LedgerBuildHandlerOptions,
} from "./ledger-build-handler.js";
import {
  createMaterialReviewHandler,
  type MaterialReviewHandlerOptions,
} from "./material-review-handler.js";
import { withJobIds } from "./model-call-log.js";
import {
  createProfileDerivationHandler,
  type ProfileDerivationHandlerOptions,
} from "./profile-derivation-handler.js";
import {
  createRepositoryReadHandler,
  type RepositoryReadHandlerOptions,
} from "./repository-read-handler.js";
import { withRequestId } from "./request-trace.js";
import { createResearchHandler, type ResearchHandlerOptions } from "./research-handler.js";
import { createRunJobHandler, type RunJobHandlerOptions } from "./run-job-handler.js";

export interface WorkerOptions {
  readonly queue: RunWorkerOptions;
  readonly runs: RunJobHandlerOptions;
  /** Live briefs to extract (ADR 0011, D9); unset, the worker takes run jobs only. */
  readonly briefs?: BriefExtractionHandlerOptions;
  /** Career profiles to derive (ADR 0011, D9); unset, the worker takes none. */
  readonly profiles?: ProfileDerivationHandlerOptions;
  /** Critic passes on saved cover letters (#2525); unset, the worker takes none. */
  readonly reviews?: MaterialReviewHandlerOptions;
  /** Research runs the candidate approved (#2560); unset, the worker takes none. */
  readonly research?: ResearchHandlerOptions;
  /** Accomplishment ledgers to build (#3520); unset, the worker takes none. */
  readonly ledgers?: LedgerBuildHandlerOptions;
  /** Public repositories to read for career facts (#4201); unset, the worker takes none. */
  readonly repositories?: RepositoryReadHandlerOptions;
}

export interface Worker extends RunWorker {
  /** How long no job has been running, in milliseconds; undefined while one is. */
  readonly idleMs: () => number | undefined;
}

/**
 * Starts executing queued runs, and extracting queued briefs and deriving queued career profiles
 * when given their options, through the application service the composition root built.
 */
export async function startWorker(
  options: WorkerOptions,
  now: () => number = Date.now,
): Promise<Worker> {
  const handle = createRunJobHandler(options.runs);
  const extract =
    options.briefs === undefined ? undefined : createBriefExtractionHandler(options.briefs);
  const derive =
    options.profiles === undefined ? undefined : createProfileDerivationHandler(options.profiles);
  const review =
    options.reviews === undefined ? undefined : createMaterialReviewHandler(options.reviews);
  const research =
    options.research === undefined ? undefined : createResearchHandler(options.research);
  const buildLedger =
    options.ledgers === undefined ? undefined : createLedgerBuildHandler(options.ledgers);
  const readRepositories =
    options.repositories === undefined
      ? undefined
      : createRepositoryReadHandler(options.repositories);
  let running = 0;
  let lastActiveAt = now();
  const tracked = async <Result>(work: () => Promise<Result>): Promise<Result> => {
    running += 1;
    try {
      return await work();
    } finally {
      running -= 1;
      lastActiveAt = now();
    }
  };
  const worker = await startRunWorker(
    options.queue,
    (job, control) => tracked(() => withRequestId(job.requestId, () => handle(job, control))),
    {
      ...(extract === undefined
        ? {}
        : { briefExtraction: (job) => tracked(() => withJobIds(job, () => extract(job))) }),
      ...(derive === undefined
        ? {}
        : {
            profileDerivation: (job, control) =>
              tracked(() => withJobIds(job, () => derive(job, control))),
          }),
      ...(review === undefined ? {} : { materialReview: (job) => tracked(() => review(job)) }),
      ...(research === undefined ? {} : { research: (job) => tracked(() => research(job)) }),
      ...(buildLedger === undefined
        ? {}
        : { ledgerBuild: (job) => tracked(() => withJobIds(job, () => buildLedger(job))) }),
      ...(readRepositories === undefined
        ? {}
        : { repositoryRead: (job) => tracked(() => readRepositories(job)) }),
    },
  );
  return {
    stop: (stopOptions) => worker.stop(stopOptions),
    idleMs: () => (running > 0 ? undefined : now() - lastActiveAt),
  };
}

export interface DrainOptions extends StopRunWorkerOptions {
  /** How long the worker may find no job before it stops, in milliseconds. */
  readonly idleMs: number;
  /** How often it checks, in milliseconds. Defaults to 1,000. */
  readonly checkEveryMs?: number;
  /** Called once the worker has stopped, or failed to; the entry point exits there. */
  readonly onStopped: (error?: unknown) => void;
}

/**
 * Drain mode, for a worker that runs as a Cloud Run job: once no job has run for `idleMs`, the
 * worker stops and the job execution ends. Jobs queued for later stay queued for the next
 * execution. A job claimed just as it stops gets the whole grace period, so give it the run's
 * longest duration: the step is never cut short.
 */
export function stopWhenIdle(worker: Worker, options: DrainOptions): () => void {
  const timer = setInterval(() => {
    const idle = worker.idleMs();
    if (idle === undefined || idle < options.idleMs) return;
    clearInterval(timer);
    worker.stop(options.graceMs === undefined ? {} : { graceMs: options.graceMs }).then(
      () => options.onStopped(),
      (error: unknown) => options.onStopped(error),
    );
  }, options.checkEveryMs ?? 1_000);
  return () => clearInterval(timer);
}

export interface ShutdownOptions extends StopRunWorkerOptions {
  readonly signals?: readonly NodeJS.Signals[];
  /** Called once the worker has stopped, or failed to; the entry point exits there. */
  readonly onStopped: (error?: unknown) => void;
}

/**
 * Stops the worker on SIGTERM, as Cloud Run sends before it stops an instance, or SIGINT. The
 * worker stops claiming at once and gives the job in flight the grace period.
 */
export function stopOnSignals(worker: RunWorker, options: ShutdownOptions): () => void {
  const signals = options.signals ?? ["SIGTERM", "SIGINT"];
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    worker.stop(options.graceMs === undefined ? {} : { graceMs: options.graceMs }).then(
      () => options.onStopped(),
      (error: unknown) => options.onStopped(error),
    );
  };
  for (const signal of signals) process.once(signal, stop);
  return () => {
    for (const signal of signals) process.off(signal, stop);
  };
}
