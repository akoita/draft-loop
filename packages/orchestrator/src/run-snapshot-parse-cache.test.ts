import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RunSnapshot } from "./index.js";
import {
  enableParsedRunSnapshotCache,
  forgetParsedRunSnapshots,
  parsedRunSnapshot,
} from "./run-snapshot-parse-cache.js";

const freeze = (run: RunSnapshot) => Object.freeze(run);
const snapshotText = (state: string) =>
  JSON.stringify({ runId: "run-1", state, padding: "x".repeat(300 * 1024) });

describe("parsed run snapshots", () => {
  beforeEach(() => enableParsedRunSnapshotCache());
  afterEach(() => forgetParsedRunSnapshots());

  it("reuses the parsed snapshot for the same text and parses changed text", () => {
    const first = parsedRunSnapshot("run-1", snapshotText("reviewing"), freeze);
    expect(parsedRunSnapshot("run-1", snapshotText("reviewing"), freeze)).toBe(first);

    const changed = parsedRunSnapshot("run-1", snapshotText("awaiting-approval"), freeze);
    expect(changed).not.toBe(first);
    expect(changed.state).toBe("awaiting-approval");
  });

  it("parses small snapshots every time", () => {
    const text = JSON.stringify({ runId: "run-2", state: "drafting" });
    expect(parsedRunSnapshot("run-2", text, freeze)).not.toBe(
      parsedRunSnapshot("run-2", text, freeze),
    );
  });
});

describe("parsed run snapshots when the cache is off", () => {
  it("parses every time, as the worker does", () => {
    enableParsedRunSnapshotCache(false);
    const text = snapshotText("reviewing");
    expect(parsedRunSnapshot("run-1", text, freeze)).not.toBe(
      parsedRunSnapshot("run-1", text, freeze),
    );
  });
});
