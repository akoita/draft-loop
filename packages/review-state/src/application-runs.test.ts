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

  it("reads the rows in one store call and reads only the runs it misses whole", async () => {
    const runs = [summary(0), summary(1), summary(2)];
    const statusReads: string[] = [];
    const listCalls: (readonly string[])[] = [];
    const reader = createApplicationRunRowsReader({
      readRunModels: async () => undefined,
      readRunListRows: async ({ runIds }) => {
        listCalls.push(runIds);
        return runIds
          .filter((runId) => runId !== "run-01")
          .map((runId) => ({
            runId,
            state: "approved",
            round: 3,
            startedAt: runs.find((run) => run.id === runId)?.startedAt ?? "",
            scoreVector: { relevance: 0.5, evidence: 1 },
            models: {
              author: { company: "anthropic", modelId: "claude-haiku", effort: "low" as const },
              critic: { company: "openai", modelId: "gpt-luna" },
            },
          }));
      },
      status: async ({ runId }) => {
        statusReads.push(runId ?? "");
        const run = runs.find((candidate) => candidate.id === runId);
        return run === undefined ? undefined : snapshot(run.id, run.startedAt);
      },
    });

    const rows = await reader("/workspace", { runs }, "run-03");
    expect(listCalls).toEqual([["run-03", "run-02", "run-01"]]);
    expect(statusReads).toEqual(["run-01"]);
    expect(rows?.map((row) => [row.runId, row.round, row.authorModel])).toEqual([
      ["run-03", 3, "claude-haiku"],
      ["run-02", 3, "claude-haiku"],
      ["run-01", 2, ""],
    ]);

    // A second read asks the store again only for the latest run, whose row may still move.
    await reader("/workspace", { runs }, "run-03");
    expect(listCalls[1]).toEqual(["run-03"]);
  });
});
