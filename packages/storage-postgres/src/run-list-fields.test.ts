import { describe, expect, it } from "vitest";
import type { PostgresStorage } from "./postgres-storage.js";
import { createTestSchema } from "./test-schema.js";

/** Set by the CI `Server storage` job and by developers with a local server; skipped otherwise. */
const connectionString = process.env.DRAFT_LOOP_TEST_POSTGRES_URL;

const at = "2026-12-12T08:00:00.000Z";
const later = "2026-12-12T09:00:00.000Z";
const modelConfiguration = {
  author: {
    company: "anthropic",
    modelId: "claude-haiku",
    profile: { runtime: { effort: "low" } },
  },
  critic: { company: "openai", modelId: "gpt-luna" },
};
const listKey = (runId: string) => `draft-loop:orchestration:list:${runId}`;

async function saveSnapshot(
  storage: PostgresStorage,
  runId: string,
  contextSnapshotId: string,
  updatedAt: string,
  round: number,
  scoreVector: Record<string, number> | null,
) {
  await storage.saveRunSnapshot({
    workspaceId: "workspace-1",
    runId,
    contextSnapshotId,
    state: round === 1 ? "drafting" : "awaiting-approval",
    round,
    currentStep: null,
    budget: { maxRounds: 3 },
    artifactId: null,
    approval: "pending",
    totalCostUsd: 0,
    startedAt: at,
    updatedAt,
    lastError: null,
    payload: {
      runId,
      latestEvaluation: scoreVector === null ? null : { scoreVector },
      executionHistory: [{ large: "x".repeat(10_000) }],
    },
  });
}

describe.runIf(connectionString !== undefined)("Postgres run list fields", () => {
  const url = connectionString ?? "";

  it("reads each run's newest snapshot and keeps the parsed fields for the next read", async () => {
    const { open, drop } = await createTestSchema(url, "run_list_fields");
    const tenantA = await open("tenant-a");
    const tenantB = await open("tenant-b");
    try {
      await tenantA.saveWorkspace({
        id: "workspace-1",
        state: "drafting",
        createdAt: at,
        updatedAt: at,
      });
      for (const [id, payload] of [
        ["context-1", { modelConfiguration, requirements: [] }],
        ["context-2", { requirements: [] }],
      ] as const) {
        await tenantA.saveContextSnapshot({
          id,
          workspaceId: "workspace-1",
          schemaVersion: 1,
          createdAt: at,
          payload,
        });
      }
      await saveSnapshot(tenantA, "run-1", "context-1", at, 1, null);
      await saveSnapshot(tenantA, "run-1", "context-1", later, 2, { relevance: 0.8 });
      await saveSnapshot(tenantA, "run-2", "context-2", at, 1, null);

      const sorted = async () =>
        [...(await tenantA.readRunListFields(["run-1", "run-2", "run-unknown"]))].sort(
          (left, right) => left.runId.localeCompare(right.runId),
        );
      const expected = [
        {
          runId: "run-1",
          state: "awaiting-approval",
          round: 2,
          startedAt: at,
          scoreVector: { relevance: 0.8 },
          modelConfiguration,
        },
        {
          runId: "run-2",
          state: "drafting",
          round: 1,
          startedAt: at,
          scoreVector: null,
          modelConfiguration: null,
        },
      ];
      await expect(sorted()).resolves.toEqual(expected);
      await expect(tenantA.get(listKey("run-1"))).resolves.toBe(
        JSON.stringify({ updatedAt: later, scoreVector: { relevance: 0.8 }, modelConfiguration }),
      );
      await expect(tenantB.readRunListFields(["run-1"])).resolves.toEqual([]);

      // A second read takes the kept score and models, not the payloads.
      await tenantA.set(
        listKey("run-1"),
        JSON.stringify({ updatedAt: later, scoreVector: { relevance: 0.9 }, modelConfiguration }),
      );
      await expect(sorted()).resolves.toMatchObject([{ scoreVector: { relevance: 0.9 } }, {}]);

      // A newer snapshot makes the kept score stale; the models are kept.
      await saveSnapshot(tenantA, "run-1", "context-1", "2026-12-12T10:00:00.000Z", 3, {
        relevance: 0.7,
      });
      await expect(sorted()).resolves.toMatchObject([
        { round: 3, scoreVector: { relevance: 0.7 }, modelConfiguration },
        {},
      ]);
      await expect(tenantA.readRunListFields([])).resolves.toEqual([]);
    } finally {
      await tenantA.close();
      await tenantB.close();
      await drop();
    }
  });
});
