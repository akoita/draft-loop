import type { RunSnapshot } from "@draft-loop/orchestrator";
import { describe, expect, it } from "vitest";

import {
  applicationRunReadConcurrency,
  createApplicationRunRowsReader,
} from "./application-runs.js";

function summary(index: number) {
  const day = String(index + 1).padStart(2, "0");
  return {
    id: `run-${day}`,
    state: "approved",
    startedAt: `2026-12-${day}T08:00:00.000Z`,
    updatedAt: `2026-12-${day}T09:00:00.000Z`,
  };
}

function snapshot(runId: string, startedAt: string): RunSnapshot {
  return { runId, startedAt, round: 2, state: "approved" } as unknown as RunSnapshot;
}

describe("application run rows", () => {
  it("reads a few runs at a time and keeps the newest first", async () => {
    const runs = Array.from({ length: 10 }, (_, index) => summary(index));
    let reading = 0;
    let mostAtOnce = 0;
    const reader = createApplicationRunRowsReader({
      readRunModels: async () => undefined,
      status: async ({ runId }) => {
        reading += 1;
        mostAtOnce = Math.max(mostAtOnce, reading);
        await new Promise((resolve) => setTimeout(resolve, 5));
        reading -= 1;
        const run = runs.find((candidate) => candidate.id === runId);
        return run === undefined ? undefined : snapshot(run.id, run.startedAt);
      },
    });

    const rows = await reader("/workspace", { runs }, "run-10");

    expect(mostAtOnce).toBeGreaterThan(1);
    expect(mostAtOnce).toBeLessThanOrEqual(applicationRunReadConcurrency);
    expect(rows?.map((row) => row.runId)).toEqual([...runs].reverse().map((run) => run.id));
  });

  it("leaves out a run whose snapshot is gone", async () => {
    const runs = [summary(0), summary(1), summary(2)];
    const reader = createApplicationRunRowsReader({
      readRunModels: async () => undefined,
      status: async ({ runId }) => {
        if (runId === "run-02") return undefined;
        const run = runs.find((candidate) => candidate.id === runId);
        return run === undefined ? undefined : snapshot(run.id, run.startedAt);
      },
    });

    const rows = await reader("/workspace", { runs }, "run-03");

    expect(rows?.map((row) => row.runId)).toEqual(["run-03", "run-01"]);
  });
});
