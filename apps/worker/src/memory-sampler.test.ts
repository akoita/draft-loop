import { afterEach, describe, expect, it, vi } from "vitest";
import { memorySample, withMemorySamples } from "./memory-sampler.js";

describe("memory samples while a job runs", () => {
  afterEach(() => vi.useRealTimers());

  it("reports on each interval and once at the end, even after a throw", async () => {
    vi.useFakeTimers();
    const reports: boolean[] = [];
    const sample = () => memorySample();
    const work = withMemorySamples(
      async () => {
        await vi.advanceTimersByTimeAsync(65);
        throw new Error("step failed");
      },
      (_, final) => reports.push(final),
      { intervalMs: 30, sample },
    );
    await expect(work).rejects.toThrow("step failed");
    expect(reports).toEqual([false, false, true]);
  });

  it("rounds each figure to megabytes", () => {
    const mb = 1024 * 1024;
    expect(
      memorySample({
        rss: 1536 * mb,
        heapUsed: 300.4 * mb,
        heapTotal: 400 * mb,
        external: 700.6 * mb,
        arrayBuffers: 10 * mb,
      }),
    ).toEqual({
      rssMb: 1536,
      heapUsedMb: 300,
      heapTotalMb: 400,
      externalMb: 701,
      arrayBuffersMb: 10,
    });
  });
});
