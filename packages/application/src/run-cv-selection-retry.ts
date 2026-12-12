/*
 * Retries for the CV selection's database reads and its record (#3810). A hosted run's database
 * can refuse a connection for a moment; one refused read used to leave the whole run without a
 * selection. Only the reads and the record are retried here, never the grading call, so a retry
 * costs nothing. An abort is rethrown at once.
 */

export interface TransientRetryOptions {
  /** The waits between attempts, in milliseconds; one more attempt than waits. */
  readonly delaysMs?: readonly number[];
  readonly sleep?: (ms: number) => Promise<void>;
  readonly signal?: AbortSignal | undefined;
}

export const defaultRetryDelaysMs: readonly number[] = [500, 2000, 6000];

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function aborted(error: unknown, signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true || (error instanceof Error && error.name === "AbortError");
}

/** Runs `work`, trying again after each wait when it throws; the last failure is rethrown. */
export async function retryTransient<T>(
  work: () => Promise<T>,
  options: TransientRetryOptions = {},
): Promise<T> {
  const delays = options.delaysMs ?? defaultRetryDelaysMs;
  const sleep = options.sleep ?? wait;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      const delay = delays[attempt];
      if (delay === undefined || aborted(error, options.signal)) throw error;
      await sleep(delay);
    }
  }
}
