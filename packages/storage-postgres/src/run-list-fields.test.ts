import { describe, expect, it } from "vitest";
import { createTestSchema } from "./test-schema.js";

/** Set by the CI `Server storage` job and by developers with a local server; skipped otherwise. */
const connectionString = process.env.DRAFT_LOOP_TEST_POSTGRES_URL;

const runKey = (runId: string) => `draft-loop:orchestration:run:${runId}`;
const at = "2026-12-12T08:00:00.000Z";
const modelConfiguration = {
  author: {
    company: "anthropic",
    modelId: "claude-haiku",
    profile: { runtime: { effort: "low" } },
  },
  critic: { company: "openai", modelId: "gpt-luna" },
};

describe.runIf(connectionString !== undefined)("Postgres run list fields", () => {
  const url = connectionString ?? "";

  it("reads only the list fields of the tenant's named runs", async () => {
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
      await tenantA.saveContextSnapshot({
        id: "context-1",
        workspaceId: "workspace-1",
        schemaVersion: 1,
        createdAt: at,
        payload: { modelConfiguration, requirements: [] },
      });
      await tenantA.set(
        runKey("run-1"),
        JSON.stringify({
          runId: "run-1",
          workspaceId: "workspace-1",
          contextSnapshotId: "context-1",
          state: "approved",
          round: 2,
          startedAt: at,
          latestEvaluation: { scoreVector: { relevance: 0.8, evidence: 0.6 } },
          executionHistory: [{ large: "x".repeat(10_000) }],
        }),
      );
      await tenantA.set(
        runKey("run-2"),
        JSON.stringify({
          runId: "run-2",
          workspaceId: "workspace-1",
          contextSnapshotId: "context-missing",
          state: "drafting",
          round: 1,
          startedAt: at,
          latestEvaluation: null,
        }),
      );
      await tenantB.set(
        runKey("run-3"),
        JSON.stringify({ runId: "run-3", state: "approved", round: 1, startedAt: at }),
      );

      const fields = await tenantA.readRunListFields(["run-1", "run-2", "run-3", "run-unknown"]);

      expect([...fields].sort((left, right) => left.runId.localeCompare(right.runId))).toEqual([
        {
          runId: "run-1",
          state: "approved",
          round: 2,
          startedAt: at,
          scoreVector: { relevance: 0.8, evidence: 0.6 },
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
      ]);
      await expect(tenantA.readRunListFields([])).resolves.toEqual([]);
    } finally {
      await tenantA.close();
      await tenantB.close();
      await drop();
    }
  });
});
