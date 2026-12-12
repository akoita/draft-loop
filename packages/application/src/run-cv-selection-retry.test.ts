import { describe, expect, it } from "vitest";

import { retryTransient } from "./run-cv-selection-retry.js";

describe("retryTransient", () => {
  it("returns the first success and waits between failed tries", async () => {
    const waits: number[] = [];
    let tries = 0;
    const result = await retryTransient(
      async () => {
        tries += 1;
        if (tries < 3) throw new Error("refused");
        return "read";
      },
      { delaysMs: [5, 6, 7], sleep: async (ms) => void waits.push(ms) },
    );
    expect(result).toBe("read");
    expect(waits).toEqual([5, 6]);
  });

  it("rethrows the last failure once the waits are used up", async () => {
    let tries = 0;
    await expect(
      retryTransient(
        async () => {
          tries += 1;
          throw new Error(`refused ${tries}`);
        },
        { delaysMs: [1], sleep: async () => undefined },
      ),
    ).rejects.toThrow("refused 2");
  });

  it("does not try again after an abort", async () => {
    const controller = new AbortController();
    controller.abort();
    let tries = 0;
    await expect(
      retryTransient(
        async () => {
          tries += 1;
          throw new Error("stopped");
        },
        { delaysMs: [1, 1], sleep: async () => undefined, signal: controller.signal },
      ),
    ).rejects.toThrow("stopped");
    expect(tries).toBe(1);
  });
});
