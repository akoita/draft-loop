import type { PgBoss, Queue } from "pg-boss";
import { z } from "zod";

const identifierSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u);

export const ledgerBuildQueueName = "draft-loop-ledger-builds";

/**
 * What a queued accomplishment ledger build carries (#3520): ids and the reviewed profile version
 * it was queued for, never profile content. The worker reads the profile when it claims the job,
 * and a version that already has a ledger costs no model call.
 */
export const ledgerBuildJobSchema = z.strictObject({
  tenantId: identifierSchema,
  workspaceId: identifierSchema,
  profileId: identifierSchema,
  profileVersion: z.number().int().positive(),
  /** Extend the version's existing ledger instead of keeping it as it is (#3710). */
  extend: z.boolean().optional(),
});

export type LedgerBuildJob = z.infer<typeof ledgerBuildJobSchema>;

/** One build per profile version: the key the queue deduplicates on. */
export function ledgerBuildJobKey(
  job: Pick<LedgerBuildJob, "tenantId" | "workspaceId" | "profileId" | "profileVersion">,
): string {
  return `${job.tenantId}/${job.workspaceId}/${job.profileId}@${job.profileVersion}`;
}

/**
 * How one claimed build ended, kept as the job's output: the application's outcomes, or the
 * worker's refusals before any provider call. Words only, never content.
 */
export const ledgerBuildOutcomes = [
  "built",
  "kept",
  /** A newer reviewed version exists; its own job builds that one. */
  "superseded",
  "not-reviewed",
  "paused",
  "over-limit",
  "consent-required",
  "record-erased",
  "unavailable",
] as const;

export type LedgerBuildJobOutcome = (typeof ledgerBuildOutcomes)[number];

/** Where a profile version's build stands. */
export type LedgerBuildState =
  | { readonly status: "pending" }
  | { readonly status: "done"; readonly outcome: LedgerBuildJobOutcome }
  /** The build failed its retries, as after provider errors; runs go on without a ledger. */
  | { readonly status: "failed" };

/**
 * One call per profile subject, so a longer expiry than a critic pass, and one retry, which keeps
 * a failing provider from repeating the spend.
 */
export const ledgerBuildQueueSettings: Omit<Queue, "name"> = {
  policy: "exclusive",
  retryLimit: 1,
  retryDelay: 60,
  retryBackoff: true,
  retryDelayMax: 600,
  heartbeatSeconds: 60,
  expireInSeconds: 20 * 60,
  deleteAfterSeconds: 7 * 24 * 60 * 60,
};

/** The producer side of ledger builds, as the API uses it. */
export interface LedgerBuildQueue {
  /** Queues the build; false when one for the same profile version already waits or runs. */
  readonly enqueueLedgerBuild: (job: LedgerBuildJob) => Promise<boolean>;
  /** Where the version's newest build stands; undefined when none was queued. */
  readonly ledgerBuildState: (
    key: Pick<LedgerBuildJob, "tenantId" | "workspaceId" | "profileId" | "profileVersion">,
  ) => Promise<LedgerBuildState | undefined>;
}

const outstanding: ReadonlySet<string> = new Set(["created", "retry", "active"]);
const outputSchema = z.object({ outcome: z.enum(ledgerBuildOutcomes) });

/** @internal Shared with the run queue; not part of the package's exports. */
export function ledgerBuildQueue(boss: PgBoss): LedgerBuildQueue {
  return {
    enqueueLedgerBuild: async (job) => {
      const data = ledgerBuildJobSchema.parse(job);
      const id = await boss.send(ledgerBuildQueueName, data, {
        singletonKey: ledgerBuildJobKey(data),
      });
      return id !== null;
    },
    ledgerBuildState: async (key) => {
      const [newest] = (
        await boss.findJobs(ledgerBuildQueueName, { key: ledgerBuildJobKey(key) })
      ).sort((a, b) => b.createdOn.getTime() - a.createdOn.getTime());
      if (newest === undefined) return undefined;
      if (outstanding.has(newest.state)) return { status: "pending" };
      const output = outputSchema.safeParse(newest.output);
      if (newest.state !== "completed" || !output.success) return { status: "failed" };
      return { status: "done", outcome: output.data.outcome };
    },
  };
}
