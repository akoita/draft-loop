import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { materialReviewQueueName } from "./material-review-queue.js";
import {
  briefExtractionQueueName,
  grantRunQueueAccess,
  migrateRunQueue,
  openRunQueue,
  type RunQueue,
  runJobHeartbeatSeconds,
  runQueueName,
} from "./pg-boss-run-queue.js";
import { profileDerivationQueueName } from "./profile-derivation-queue.js";
import { researchQueueName } from "./research-queue.js";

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

describe.runIf(connectionString !== undefined)("Postgres run queue", () => {
  const url = connectionString ?? "";
  const schema = `queue_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Client({ connectionString: url });
  let queue: RunQueue;

  const jobs = async () =>
    (
      await admin.query(
        `SELECT state, data, singleton_key, start_after, heartbeat_seconds FROM ${schema}.job WHERE name = $1 ORDER BY created_on`,
        [runQueueName],
      )
    ).rows;

  beforeAll(async () => {
    await admin.connect();
    await admin.query(`DO $$
      BEGIN
        CREATE ROLE ${runtimeRole} LOGIN PASSWORD '${runtimePassword}';
      EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
      END $$`);
    await migrateRunQueue({ connectionString: url, schema });
    // Migrating again is how a deploy upgrades; it must be harmless on a current schema.
    await migrateRunQueue({ connectionString: url, schema });
    await grantRunQueueAccess({ connectionString: url, schema }, runtimeRole);
    queue = await openRunQueue({ connectionString: runtimeUrl(url), schema });
  });

  afterAll(async () => {
    await queue?.close();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  });

  it("queues one job per run, carrying only ids", async () => {
    const job = { tenantId: "tenant-a", workspaceId: "workspace-1", runId: "run-1" };

    await queue.enqueue(job);
    await queue.enqueue(job);

    expect(await jobs()).toEqual([
      expect.objectContaining({
        state: "created",
        data: job,
        singleton_key: "tenant-a/workspace-1/run-1",
        // A long round must not look like a crash to the queue (#3510).
        heartbeat_seconds: runJobHeartbeatSeconds,
      }),
    ]);
  });

  it("holds a job until its start time", async () => {
    const startAfter = new Date(Date.now() + 60 * 60 * 1000);

    await queue.enqueue(
      { tenantId: "tenant-a", workspaceId: "workspace-1", runId: "run-2" },
      { startAfter },
    );

    const [job] = (await jobs()).filter((row) => row.data.runId === "run-2");
    expect(new Date(job?.start_after).getTime()).toBeGreaterThanOrEqual(
      startAfter.getTime() - 1_000,
    );
  });

  it("refuses a job that carries more than ids", async () => {
    await expect(
      queue.enqueue({
        tenantId: "tenant-a",
        workspaceId: "workspace-1",
        runId: "run-3",
        content: "candidate material",
      } as never),
    ).rejects.toThrow();
    await expect(
      queue.enqueue({ tenantId: "../x", workspaceId: "workspace-1", runId: "run-3" }),
    ).rejects.toThrow();
  });

  it("queues one brief extraction per brief version, carrying only ids", async () => {
    const job = {
      tenantId: "tenant-a",
      workspaceId: "workspace-1",
      applicationId: "app-1",
      briefId: "brief-1",
      version: 1,
    };

    await queue.enqueueBriefExtraction(job);
    await queue.enqueueBriefExtraction(job);
    await queue.enqueueBriefExtraction({ ...job, version: 2 });

    const extractions = (
      await admin.query(
        `SELECT data, singleton_key FROM ${schema}.job WHERE name = $1 ORDER BY created_on`,
        [briefExtractionQueueName],
      )
    ).rows;
    expect(extractions).toEqual([
      { data: job, singleton_key: "tenant-a/workspace-1/brief-1@1" },
      { data: { ...job, version: 2 }, singleton_key: "tenant-a/workspace-1/brief-1@2" },
    ]);
    await expect(
      queue.enqueueBriefExtraction({ ...job, jobText: "candidate material" } as never),
    ).rejects.toThrow();
  });

  it("tells a waiting brief extraction from a failed one and from none", async () => {
    const job = {
      tenantId: "tenant-a",
      workspaceId: "workspace-1",
      applicationId: "app-1",
      briefId: "brief-2",
      version: 1,
    };
    const { applicationId: _application, ...version } = job;

    expect(await queue.briefExtractionState(version)).toBeUndefined();
    await queue.enqueueBriefExtraction(job);
    expect(await queue.briefExtractionState(version)).toBe("pending");
    await admin.query(
      `UPDATE ${schema}.job SET state = 'failed' WHERE name = $1 AND singleton_key = $2`,
      [briefExtractionQueueName, "tenant-a/workspace-1/brief-2@1"],
    );
    expect(await queue.briefExtractionState(version)).toBe("failed");
    expect(await queue.briefExtractionState({ ...version, version: 2 })).toBeUndefined();
  });

  it("queues one career profile derivation at a time per profile, carrying only ids", async () => {
    const job = {
      tenantId: "tenant-a",
      workspaceId: "workspace-1",
      profileId: "career",
      providerDataApproved: true,
    };

    expect(await queue.enqueueProfileDerivation(job)).toBe(true);
    expect(await queue.enqueueProfileDerivation(job)).toBe(false);

    const derivations = (
      await admin.query(`SELECT data, singleton_key FROM ${schema}.job WHERE name = $1`, [
        profileDerivationQueueName,
      ])
    ).rows;
    expect(derivations).toEqual([{ data: job, singleton_key: "tenant-a/workspace-1/career" }]);
    await expect(
      queue.enqueueProfileDerivation({ ...job, evidence: "candidate material" } as never),
    ).rejects.toThrow();
  });

  it("reports a derivation's progress, its outcome and a cancel", async () => {
    const key = { tenantId: "tenant-a", workspaceId: "workspace-2", profileId: "career" };
    const keyed = (sql: string, values: unknown[] = []) =>
      admin.query(sql, [profileDerivationQueueName, "tenant-a/workspace-2/career", ...values]);

    expect(await queue.profileDerivationState(key)).toBeUndefined();
    expect(await queue.cancelProfileDerivation(key)).toBe(false);
    await queue.enqueueProfileDerivation({ ...key, providerDataApproved: true });
    expect(await queue.profileDerivationState(key)).toEqual({ status: "pending", started: false });

    const [{ id }] = (
      await keyed(
        `UPDATE ${schema}.job SET state = 'active' WHERE name = $1 AND singleton_key = $2 RETURNING id`,
      )
    ).rows;
    await admin.query(
      `INSERT INTO ${schema}.job_progress (job_id, completed_calls, planned_calls) VALUES ($1, 2, 5)`,
      [id],
    );
    expect(await queue.profileDerivationState(key)).toEqual({
      status: "pending",
      started: true,
      completedCalls: 2,
      plannedCalls: 5,
    });

    await keyed(
      `UPDATE ${schema}.job SET state = 'completed', output = $3 WHERE name = $1 AND singleton_key = $2`,
      [JSON.stringify({ outcome: "derived", version: 3 })],
    );
    expect(await queue.profileDerivationState(key)).toEqual({ status: "derived", version: 3 });
    await keyed(`UPDATE ${schema}.job SET output = $3 WHERE name = $1 AND singleton_key = $2`, [
      JSON.stringify({ outcome: "consent-required" }),
    ]);
    expect(await queue.profileDerivationState(key)).toEqual({
      status: "failed",
      reason: "consent-required",
    });

    // A later derivation is the newest, and a cancel ends it.
    await queue.enqueueProfileDerivation({ ...key, providerDataApproved: true });
    expect(await queue.cancelProfileDerivation(key)).toBe(true);
    expect(await queue.profileDerivationState(key)).toEqual({ status: "cancelled" });
    expect(await queue.cancelProfileDerivation(key)).toBe(false);
  });

  it("queues one critic pass per saved draft, carrying only ids, and reports its outcome", async () => {
    const key = {
      tenantId: "tenant-a",
      workspaceId: "workspace-1",
      materialId: "amd_letterfixture01",
    };
    const job = { ...key, applicationId: "app_fixture0001" };
    const keyed = (sql: string, values: unknown[] = []) =>
      admin.query(sql, [
        materialReviewQueueName,
        "tenant-a/workspace-1/amd_letterfixture01",
        ...values,
      ]);

    expect(await queue.materialReviewState(key)).toBeUndefined();
    expect(await queue.enqueueMaterialReview(job)).toBe(true);
    expect(await queue.enqueueMaterialReview(job)).toBe(false);
    expect(
      (await keyed(`SELECT data FROM ${schema}.job WHERE name = $1 AND singleton_key = $2`)).rows,
    ).toEqual([{ data: job }]);
    await expect(
      queue.enqueueMaterialReview({ ...job, letter: "candidate material" } as never),
    ).rejects.toThrow();
    expect(await queue.materialReviewState(key)).toEqual({ status: "pending" });

    await keyed(
      `UPDATE ${schema}.job SET state = 'completed', output = $3 WHERE name = $1 AND singleton_key = $2`,
      [JSON.stringify({ outcome: "revised" })],
    );
    expect(await queue.materialReviewState(key)).toEqual({ status: "done", outcome: "revised" });
    await keyed(`UPDATE ${schema}.job SET state = 'failed' WHERE name = $1 AND singleton_key = $2`);
    expect(await queue.materialReviewState(key)).toEqual({ status: "failed" });
  });

  it("queues one research run per application, carrying only ids, and reports its brief", async () => {
    const key = {
      tenantId: "tenant-a",
      workspaceId: "workspace-1",
      applicationId: "app_fixture0001",
    };
    const keyed = (sql: string, values: unknown[] = []) =>
      admin.query(sql, [researchQueueName, "tenant-a/workspace-1/app_fixture0001", ...values]);

    expect(await queue.researchState(key)).toBeUndefined();
    expect(await queue.enqueueResearch({ ...key, windowMonths: 6 })).toBe(true);
    expect(await queue.enqueueResearch(key)).toBe(false);
    expect(
      (await keyed(`SELECT data FROM ${schema}.job WHERE name = $1 AND singleton_key = $2`)).rows,
    ).toEqual([{ data: { ...key, windowMonths: 6 } }]);
    await expect(
      queue.enqueueResearch({ ...key, employer: "Example Corp" } as never),
    ).rejects.toThrow();
    expect(await queue.researchState(key)).toEqual({ status: "pending" });

    await keyed(
      `UPDATE ${schema}.job SET state = 'completed', output = $3 WHERE name = $1 AND singleton_key = $2`,
      [JSON.stringify({ outcome: "researched", briefId: "rbr_fixture0001" })],
    );
    expect(await queue.researchState(key)).toEqual({
      status: "done",
      outcome: "researched",
      briefId: "rbr_fixture0001",
    });
    await keyed(`UPDATE ${schema}.job SET state = 'failed' WHERE name = $1 AND singleton_key = $2`);
    expect(await queue.researchState(key)).toEqual({ status: "failed" });
  });

  it("does not let the runtime role change the queue's schema", async () => {
    const runtime = new pg.Client({ connectionString: runtimeUrl(url) });
    await runtime.connect();
    try {
      await expect(runtime.query(`CREATE TABLE ${schema}.intruder (id int)`)).rejects.toThrow(
        /permission denied/u,
      );
    } finally {
      await runtime.end();
    }
  });
});
