import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  grantRunQueueAccess,
  migrateRunQueue,
  openRunQueue,
  type RunQueue,
  runQueueName,
} from "./pg-boss-run-queue.js";
import { startRunWorker } from "./pg-boss-run-worker.js";

/** Set by the CI `Server storage` job and by developers with a local server; skipped otherwise. */
const connectionString = process.env.DRAFT_LOOP_TEST_POSTGRES_URL;

const runtimeRole = "draft_loop_test_app";
const runtimePassword = "draft_loop_test_app";

function runtimeUrl(url: string): string {
  const parsed = new URL(url);
  parsed.username = runtimeRole;
  parsed.password = runtimePassword;
  return parsed.toString();
}

describe.runIf(connectionString !== undefined)("Postgres run worker", () => {
  const url = connectionString ?? "";
  const schema = `queue_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Client({ connectionString: url });
  let queue: RunQueue;

  const stateOf = async (runId: string) =>
    (
      await admin.query(`SELECT state FROM ${schema}.job WHERE name = $1 AND data->>'runId' = $2`, [
        runQueueName,
        runId,
      ])
    ).rows;

  beforeAll(async () => {
    await admin.connect();
    await admin.query(`DO $$
      BEGIN
        CREATE ROLE ${runtimeRole} LOGIN PASSWORD '${runtimePassword}';
      EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
      END $$`);
    await migrateRunQueue({ connectionString: url, schema });
    await grantRunQueueAccess({ connectionString: url, schema }, runtimeRole);
    queue = await openRunQueue({ connectionString: runtimeUrl(url), schema });
  });

  afterAll(async () => {
    await queue?.close();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  });

  it("retries a dead worker's run as the next worker starts (#3752)", async () => {
    const job = { tenantId: "tenant-a", workspaceId: "workspace-1", runId: "run-dead-worker" };
    await queue.enqueue(job);
    // A worker claimed the run and was killed: the job stays active and its heartbeat stops.
    await admin.query(
      `UPDATE ${schema}.job
         SET state = 'active',
             started_on = now() - interval '20 minutes',
             heartbeat_on = now() - interval '20 minutes'
       WHERE name = $1 AND data->>'runId' = $2`,
      [runQueueName, job.runId],
    );
    const handled: string[] = [];

    // A worker that finds no job stops after a minute, sooner than the queue's first timed check.
    const worker = await startRunWorker(
      { connectionString: runtimeUrl(url), schema },
      async (claimed) => {
        handled.push(claimed.runId);
      },
    );

    try {
      // Waiting again, after the queue's retry delay: the dead attempt is over.
      expect(await stateOf(job.runId)).toEqual([{ state: "retry" }]);
      expect(handled).toEqual([]);
    } finally {
      await worker.stop({ graceMs: 0 });
    }
  });

  it("queues one waiting repository read per workspace and hands it to its handler (#4201)", async () => {
    const job = { tenantId: "tenant-a", workspaceId: "workspace-1" };
    expect(await queue.enqueueRepositoryReads(job)).toBe(true);
    expect(await queue.enqueueRepositoryReads(job)).toBe(false);
    expect(await queue.enqueueRepositoryReads({ ...job, workspaceId: "workspace-2" })).toBe(true);
    const handled: string[] = [];
    let again = false;
    const worker = await startRunWorker(
      { connectionString: runtimeUrl(url), schema },
      async () => {},
      {
        repositoryRead: async ({ workspaceId }) => {
          handled.push(workspaceId);
          // A read asked for while one runs is taken after it.
          if (!again) again = await queue.enqueueRepositoryReads({ ...job, workspaceId });
        },
      },
    );
    try {
      await expect.poll(() => handled.length, { timeout: 20_000 }).toBe(3);
      expect(again).toBe(true);
      expect(new Set(handled)).toEqual(new Set(["workspace-1", "workspace-2"]));
    } finally {
      await worker.stop({ graceMs: 0 });
    }
  }, 30_000);

  it("leaves a run whose worker still sends heartbeats alone", async () => {
    const job = { tenantId: "tenant-a", workspaceId: "workspace-1", runId: "run-live-worker" };
    await queue.enqueue(job);
    await admin.query(
      `UPDATE ${schema}.job
         SET state = 'active', started_on = now() - interval '20 minutes', heartbeat_on = now()
       WHERE name = $1 AND data->>'runId' = $2`,
      [runQueueName, job.runId],
    );

    const worker = await startRunWorker(
      { connectionString: runtimeUrl(url), schema },
      async () => {},
    );

    try {
      expect(await stateOf(job.runId)).toEqual([{ state: "active" }]);
    } finally {
      await worker.stop({ graceMs: 0 });
    }
  });
});
