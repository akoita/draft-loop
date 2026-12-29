/**
 * The daily check for new work in people's code repositories (#4213). Each worker start, and each
 * hour of a worker that stays up, looks for workspaces nobody checked today, compares their
 * repositories with GitHub and queues the reads that are due. It calls no model. A failure is
 * logged, never thrown, and never touches a run.
 */

import {
  checkRepositoriesForNewWork,
  type RepositoryCheckResult,
} from "@draft-loop/application/repository-watch";
import { GithubReadError, type GithubReader } from "@draft-loop/ingestion/github-repository";
import { openRunQueue, type RepositoryReadJob, type RunQueueOptions } from "@draft-loop/run-queue";
import type { WorkspaceSettingsPort } from "@draft-loop/storage";
import {
  createPostgresRepositoryWatch,
  type RepositoryWatchDirectory,
} from "@draft-loop/storage-postgres";

import { errorFields, logLine } from "./logging.js";

const dayMs = 24 * 60 * 60 * 1_000;
/** Work of people who have not used the service for this long waits until they are back. */
const activeWithinDays = 30;
const maximumOrganisations = 1_000;
const hourMs = 60 * 60 * 1_000;

export interface RepositoryWatchPorts
  extends Pick<RepositoryWatchDirectory, "organisationsActiveSince" | "workspacesDue"> {
  /** The one tenant of an owner deployment, which records no activity. */
  readonly ownerTenantId?: string;
  /** Whether the feature reaches an organisation; every organisation when unset. */
  readonly reaches?: (tenantId: string) => boolean;
  readonly settingsFor: (job: RepositoryReadJob) => WorkspaceSettingsPort;
  readonly workspaceRoot: (job: RepositoryReadJob) => string;
  readonly recordErased: (job: RepositoryReadJob) => Promise<boolean>;
  readonly reader: Pick<GithubReader, "head">;
  readonly queueReads: (job: RepositoryReadJob) => Promise<unknown>;
  /** Ids and counts only: never which repository. */
  readonly onChecked?: (job: RepositoryReadJob, result: RepositoryCheckResult) => void;
  readonly onError?: (job: RepositoryReadJob, error: unknown) => void;
}

/** Checks every workspace that is due; stops early when GitHub asks to wait. */
export async function sweepRepositoryWatch(
  ports: RepositoryWatchPorts,
  now: Date,
): Promise<{ readonly workspaces: number; readonly stopped: boolean }> {
  const day = now.toISOString().slice(0, 10);
  const since = new Date(now.getTime() - activeWithinDays * dayMs);
  const active = await ports.organisationsActiveSince(since, maximumOrganisations);
  const organisations = new Set([
    ...(ports.ownerTenantId === undefined ? [] : [ports.ownerTenantId]),
    ...active,
  ]);
  let workspaces = 0;
  for (const tenantId of organisations) {
    if (ports.reaches?.(tenantId) === false) continue;
    for (const workspaceId of await ports.workspacesDue(tenantId, day)) {
      const job = { tenantId, workspaceId };
      try {
        if (await ports.recordErased(job)) continue;
        const result = await checkRepositoriesForNewWork(
          { settings: ports.settingsFor(job), reader: ports.reader, now: () => now },
          ports.workspaceRoot(job),
        );
        if (result === undefined) continue;
        workspaces += 1;
        if (result.requested > 0) await ports.queueReads(job);
        ports.onChecked?.(job, result);
      } catch (error) {
        // Every later question would be refused too: the next start goes on from here.
        if (error instanceof GithubReadError && error.code === "rate-limited") {
          return { workspaces, stopped: true };
        }
        ports.onError?.(job, error);
      }
    }
  }
  return { workspaces, stopped: false };
}

export interface RepositoryWatchWiring
  extends Pick<
    RepositoryWatchPorts,
    "ownerTenantId" | "reaches" | "settingsFor" | "workspaceRoot" | "recordErased" | "reader"
  > {
  readonly databaseUrl: string;
  readonly databaseSchema: string;
  readonly queue: RunQueueOptions;
}

/** Opens a one-connection directory, sweeps and closes; the queue opens only for a due read. */
export async function runRepositoryWatch(wiring: RepositoryWatchWiring): Promise<void> {
  const directory = createPostgresRepositoryWatch({
    connectionString: wiring.databaseUrl,
    schema: wiring.databaseSchema,
  });
  let queue: ReturnType<typeof openRunQueue> | undefined;
  try {
    const result = await sweepRepositoryWatch(
      {
        ...wiring,
        organisationsActiveSince: directory.organisationsActiveSince,
        workspacesDue: directory.workspacesDue,
        queueReads: async (job) => {
          queue ??= openRunQueue({ ...wiring.queue, maxConnections: 1 });
          await (await queue).enqueueRepositoryReads(job);
        },
        onChecked: (job, checked) =>
          console.info(logLine("INFO", "repositories checked", { ...job, ...checked })),
        onError: (job, error) =>
          console.error(
            logLine("ERROR", "repository check failed", { ...job, err: errorFields(error) }),
          ),
      },
      new Date(),
    );
    if (result.stopped) {
      console.warn(logLine("WARNING", "repository check stopped by github's limit", { ...result }));
    }
  } catch (error) {
    console.error(logLine("ERROR", "repository watch failed", { err: errorFields(error) }));
  } finally {
    await (await queue?.catch(() => undefined))?.close();
    await directory.close();
  }
}

/** Checks now and, in a worker that stays up, every hour; the hour never keeps it alive. */
export function startRepositoryWatch(
  wiring: RepositoryWatchWiring,
  options: { readonly staysUp: boolean },
): void {
  void runRepositoryWatch(wiring);
  if (options.staysUp) setInterval(() => void runRepositoryWatch(wiring), hourMs).unref();
}
