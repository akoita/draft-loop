import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import { describe, expect, it } from "vitest";

import { criticCallsTogether } from "./critic-calls-together.js";

const bill = (inputTokens: number, estimatedUsd: number) => ({
  usage: { inputTokens, outputTokens: 0, totalTokens: inputTokens },
  cost: { estimatedUsd },
});

const critiqued = { output: {}, ...bill(1000, 0.5) } as unknown as ModelResponse<JsonObject>;

function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

describe("critic calls together (#4131)", () => {
  it("sends the critique while the slices are still read, slices first", async () => {
    const started: string[] = [];
    const slices = gate();
    const both = criticCallsTogether({
      slices: ["a", "b"],
      sliceConcurrency: 4,
      checkSlice: async (slice) => {
        started.push(slice);
        await slices.opened;
        return slice.toUpperCase();
      },
      critique: async () => {
        started.push("critique");
        slices.open();
        return critiqued;
      },
    });
    // It would never settle if the critique waited for the slices.
    await expect(both).resolves.toEqual({ checked: ["A", "B"], response: critiqued });
    expect(started).toEqual(["a", "b", "critique"]);
  });

  it("sends only the critique when there is no slice", async () => {
    await expect(
      criticCallsTogether({
        slices: [],
        sliceConcurrency: 4,
        checkSlice: async () => "never",
        critique: async () => critiqued,
      }),
    ).resolves.toEqual({ checked: [], response: critiqued });
  });

  it("starts no further slice after the critique failed, and throws the critique's error", async () => {
    const failure = Object.assign(new Error("critique"), { billed: bill(10, 0.1) });
    const started: string[] = [];
    const first = gate();
    const both = criticCallsTogether({
      slices: ["a", "b"],
      sliceConcurrency: 1,
      checkSlice: async (slice) => {
        started.push(slice);
        await first.opened;
      },
      critique: async () => {
        setTimeout(first.open, 0);
        throw failure;
      },
    });
    await expect(both).rejects.toBe(failure);
    expect(started).toEqual(["a"]);
    expect(failure.billed).toEqual(bill(10, 0.1));
  });

  it("waits for the critique in flight when a slice failed, and counts its bill", async () => {
    const failure = new Error("slice");
    const slow = gate();
    const both = criticCallsTogether({
      slices: ["a"],
      sliceConcurrency: 4,
      checkSlice: async () => {
        setTimeout(slow.open, 0);
        throw failure;
      },
      critique: async () => {
        await slow.opened;
        return critiqued;
      },
    });
    await expect(both).rejects.toBe(failure);
    expect(failure).toMatchObject({ billed: bill(1000, 0.5) });
  });
});
