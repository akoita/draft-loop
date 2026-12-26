import type { TextEmbedder } from "@draft-loop/embeddings";
import type { RunTracer } from "@draft-loop/orchestrator";

/*
 * Background reading that stays out of a run's way (#4163). The local model computes on the main
 * thread: while it reads a passage the worker sends no request and reads no answer, and on one
 * processor a passage can take a second. So a run's passages are read one at a time, only
 * while the run is waiting for a model's answer.
 */

/** How long a call has been out before reading starts, so its request is fully sent. */
export const modelCallSettleMs = 3_000;

/** The rest before each passage, in which the run's own work goes on. */
export const readingRestMs = 100;

const pollMs = 250;

/** Waits for a good moment to read one passage; returns at once when `hurried` says so. */
export type ReadingTurn = (hurried: () => boolean) => Promise<void>;

/** The model calls a run is waiting for. */
export class RunModelWait {
  private openCalls = 0;
  private lastStartedAt = 0;

  /** Counts `call` as open until it settles. */
  async during<Result>(call: () => Promise<Result>): Promise<Result> {
    this.openCalls += 1;
    this.lastStartedAt = Date.now();
    try {
      return await call();
    } finally {
      this.openCalls -= 1;
    }
  }

  /** Resolves while the run only waits for a model, or once `hurried` is true. */
  readonly turn: ReadingTurn = async (hurried) => {
    if (hurried()) return;
    await rest(readingRestMs);
    while (!hurried() && !this.isSettled()) await rest(pollMs);
  };

  private isSettled(): boolean {
    return this.openCalls > 0 && Date.now() - this.lastStartedAt >= modelCallSettleMs;
  }
}

function rest(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const waitByTracer = new WeakMap<RunTracer, RunModelWait>();

/** The model wait of the run this tracer belongs to; its calls and its map share one. */
export function runModelWait(tracer: RunTracer): RunModelWait {
  let wait = waitByTracer.get(tracer);
  if (wait === undefined) {
    wait = new RunModelWait();
    waitByTracer.set(tracer, wait);
  }
  return wait;
}

/** The embedder, reading one text at a time and taking a turn before each. */
export function patientEmbedder(
  embedder: TextEmbedder,
  turn: ReadingTurn,
  hurried: () => boolean,
): TextEmbedder {
  return {
    identity: embedder.identity,
    dispose: () => embedder.dispose(),
    embed: async (texts, role, options) => {
      const vectors: Float32Array[] = [];
      for (const text of texts) {
        await turn(() => hurried() || options?.signal?.aborted === true);
        vectors.push(...(await embedder.embed([text], role, options)));
      }
      return vectors;
    },
  };
}
