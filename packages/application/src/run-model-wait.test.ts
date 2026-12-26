import type { TextEmbedder } from "@draft-loop/embeddings";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  modelCallSettleMs,
  patientEmbedder,
  type ReadingTurn,
  RunModelWait,
} from "./run-model-wait.js";

const passageMs = 1_000;

/** Holds the clock for a second per text, as the local model holds the thread. */
function blockingEmbedder(read: string[]): TextEmbedder {
  return {
    identity: { modelId: "m" } as TextEmbedder["identity"],
    embed: async (texts) => {
      vi.setSystemTime(Date.now() + texts.length * passageMs);
      read.push(...texts);
      return texts.map((text) => new Float32Array([text.length]));
    },
    dispose: async () => undefined,
  };
}

const texts = Array.from({ length: 8 }, (_, index) => "x".repeat(index + 1));
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe("reading passages while a run waits for a model (#4163)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads one passage at a time, only while a model call is out", async () => {
    const wait = new RunModelWait();
    const read: string[] = [];
    const embed = vi.spyOn({ e: blockingEmbedder(read).embed }, "e");
    const embedder = patientEmbedder({ ...blockingEmbedder(read), embed }, wait.turn, () => false);
    const vectors = embedder.embed(texts, "document");

    await vi.advanceTimersByTimeAsync(20_000);
    expect(read).toEqual([]);

    const call = wait.during(() => pause(modelCallSettleMs + 2_000));
    await vi.advanceTimersByTimeAsync(modelCallSettleMs - 1);
    expect(read).toEqual([]);
    await vi.advanceTimersByTimeAsync(2_001);
    await call;
    const readDuringCall = read.length;
    expect(readDuringCall).toBeGreaterThan(0);

    await vi.advanceTimersByTimeAsync(20_000);
    expect(read).toHaveLength(readDuringCall);

    void wait.during(() => pause(60_000));
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await vectors).map(([value]) => value)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(embed.mock.calls.every(([batch]) => batch.length === 1)).toBe(true);
  });

  it("reads the rest without waiting once it is hurried", async () => {
    const read: string[] = [];
    let hurried = false;
    const embedder = patientEmbedder(
      blockingEmbedder(read),
      new RunModelWait().turn,
      () => hurried,
    );
    const vectors = embedder.embed(texts, "document");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(read).toEqual([]);

    hurried = true;
    await vi.advanceTimersByTimeAsync(300);
    expect(await vectors).toHaveLength(texts.length);
  });

  it("stops waiting when the build is aborted", async () => {
    const abort = new AbortController();
    const turn: ReadingTurn = new RunModelWait().turn;
    const embedder = patientEmbedder(
      {
        ...blockingEmbedder([]),
        embed: async (_texts, _role, options) => {
          options?.signal?.throwIfAborted();
          return [];
        },
      },
      turn,
      () => false,
    );
    const stopped = expect(
      embedder.embed(texts, "document", { signal: abort.signal }),
    ).rejects.toThrow("stopped");
    abort.abort(new Error("stopped"));
    await vi.advanceTimersByTimeAsync(300);
    await stopped;
  });

  it("counts a failed call as answered", async () => {
    const wait = new RunModelWait();
    await expect(wait.during(() => Promise.reject(new Error("refused")))).rejects.toThrow(
      "refused",
    );
    let ready = false;
    let over = false;
    const turn = wait
      .turn(() => over)
      .then(() => {
        ready = true;
      });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ready).toBe(false);
    over = true;
    await vi.advanceTimersByTimeAsync(300);
    await turn;
  });
});
