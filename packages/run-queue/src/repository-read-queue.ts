import type { PgBoss, Queue } from "pg-boss";
import { z } from "zod";

const identifierSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u);

export const repositoryReadQueueName = "draft-loop-repository-reads";

/**
 * What a queued repository read carries (#4201): the tenant and the workspace only. Which
 * repositories to read stays in the workspace's settings, where the person asked for them, so no
 * repository name enters the queue.
 */
export const repositoryReadJobSchema = z.strictObject({
  tenantId: identifierSchema,
  workspaceId: identifierSchema,
});

export type RepositoryReadJob = z.infer<typeof repositoryReadJobSchema>;

/**
 * One job per workspace waits and one runs, so a read asked for while another runs is still
 * taken. A read records its own failures and spends at most once, so only a worker that stopped
 * is retried; the repositories it had finished are not read again.
 */
export const repositoryReadQueueSettings: Omit<Queue, "name"> = {
  policy: "stately",
  retryLimit: 1,
  retryDelay: 60,
  heartbeatSeconds: 60,
  expireInSeconds: 30 * 60,
  deleteAfterSeconds: 24 * 60 * 60,
};

/** The producer side of repository reads, as the API uses it. */
export interface RepositoryReadQueue {
  /** Queues the workspace's reads; false when a job for it already waits. */
  readonly enqueueRepositoryReads: (job: RepositoryReadJob) => Promise<boolean>;
}

/** @internal Shared with the run queue; not part of the package's exports. */
export function repositoryReadQueue(boss: PgBoss): RepositoryReadQueue {
  return {
    enqueueRepositoryReads: async (job) => {
      const data = repositoryReadJobSchema.parse(job);
      const id = await boss.send(repositoryReadQueueName, data, {
        singletonKey: `${data.tenantId}/${data.workspaceId}`,
      });
      return id !== null;
    },
  };
}
