/** How often a running job reports the worker's memory. */
export const memorySampleIntervalMs = 30_000;

/** The process's memory in MB, rounded, as `process.memoryUsage()` reports it. */
export interface MemorySample {
  readonly rssMb: number;
  readonly heapUsedMb: number;
  readonly heapTotalMb: number;
  readonly externalMb: number;
  readonly arrayBuffersMb: number;
}

const megabytes = (bytes: number): number => Math.round(bytes / (1024 * 1024));

export function memorySample(usage: NodeJS.MemoryUsage = process.memoryUsage()): MemorySample {
  return {
    rssMb: megabytes(usage.rss),
    heapUsedMb: megabytes(usage.heapUsed),
    heapTotalMb: megabytes(usage.heapTotal),
    externalMb: megabytes(usage.external),
    arrayBuffersMb: megabytes(usage.arrayBuffers),
  };
}

/**
 * Reports memory every interval while `work` runs, and once when it ends, so a worker killed for
 * memory leaves a trail of what grew: the V8 heap, or native memory such as a model runtime.
 */
export async function withMemorySamples<Result>(
  work: () => Promise<Result>,
  report: (sample: MemorySample, final: boolean) => void,
  options: {
    readonly intervalMs?: number;
    readonly sample?: () => MemorySample;
  } = {},
): Promise<Result> {
  const sample = options.sample ?? (() => memorySample());
  const timer = setInterval(
    () => report(sample(), false),
    options.intervalMs ?? memorySampleIntervalMs,
  );
  timer.unref?.();
  try {
    return await work();
  } finally {
    clearInterval(timer);
    report(sample(), true);
  }
}
