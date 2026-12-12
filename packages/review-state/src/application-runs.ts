import type {
  ApplicationService,
  ApplicationView,
  RunListRow,
  RunModels,
} from "@draft-loop/application";

import {
  type ApplicationRunInput,
  type ApplicationRunRowView,
  markChosenRun,
  maximumApplicationRuns,
  meanReadinessScore,
  normalizeApplicationRuns,
  orderApplicationRuns,
} from "@draft-loop/ui/application-run-list";

const maximumModelLength = 200;
/**
 * How many runs' snapshots are read at once. A cold list read them one by one, about a second
 * each, so opening an application with many runs took 20 seconds; a few at a time keeps well
 * inside the API's database pool.
 */
export const applicationRunReadConcurrency = 4;
/** The most rows and model pairs each cache keeps; the oldest entries go first. */
export const maximumCachedApplicationRuns = 500;

function remember<Value>(cache: Map<string, Value>, key: string, value: Value): void {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > maximumCachedApplicationRuns) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

export type ApplicationRunRowsReader = (
  root: string,
  application: Pick<ApplicationView, "runs"> & {
    readonly chosenRun?: { readonly runId: string } | null;
  },
  latestRunId: string | undefined,
) => Promise<readonly ApplicationRunRowView[] | null>;

/**
 * The review's run list for one application: each run's snapshot and recorded models, newest
 * first and capped at the bridge limit. Runs whose snapshot is gone are left out.
 *
 * Create one reader per host. A review action reloads the list, so a run's row is reused until
 * its summary's `updatedAt` changes, and its models, which never change, are read once.
 */
export function createApplicationRunRowsReader(
  service: Pick<ApplicationService, "status" | "readRunModels" | "readRunListRows">,
): ApplicationRunRowsReader {
  const rows = new Map<string, ApplicationRunInput>();
  const models = new Map<string, RunModels>();

  async function modelsFor(root: string, runId: string): Promise<RunModels | undefined> {
    const key = `${root}:${runId}`;
    const cached = models.get(key);
    if (cached !== undefined) return cached;
    const read = await service.readRunModels?.({ root, runId });
    if (read !== undefined) remember(models, key, read);
    return read;
  }

  /** A row from the store's list fields, which need no run snapshot or context read. */
  function listedRow(root: string, listed: RunListRow): ApplicationRunInput {
    if (listed.models !== undefined) remember(models, `${root}:${listed.runId}`, listed.models);
    const runModels = listed.models ?? models.get(`${root}:${listed.runId}`);
    const score = meanReadinessScore(listed.scoreVector as Readonly<Record<string, number>> | null);
    return {
      runId: listed.runId,
      startedAt: listed.startedAt,
      authorModel: (runModels?.author.modelId ?? "").slice(0, maximumModelLength),
      criticModel: (runModels?.critic.modelId ?? "").slice(0, maximumModelLength),
      ...(runModels?.author.effort === undefined ? {} : { authorEffort: runModels.author.effort }),
      ...(runModels?.critic.effort === undefined ? {} : { criticEffort: runModels.critic.effort }),
      round: listed.round,
      state: listed.state,
      ...(score === undefined ? {} : { score }),
    };
  }

  const rowKey = (root: string, runId: string, updatedAt: string) =>
    `${root}:${runId}:${updatedAt}`;

  async function rowFor(
    root: string,
    runId: string,
    updatedAt: string,
    latest: boolean,
    listed: RunListRow | undefined,
  ): Promise<ApplicationRunInput | undefined> {
    const key = rowKey(root, runId, updatedAt);
    // The latest run may still be moving while its summary's `updatedAt` stands still, since
    // that projection is written only when a run comes back; read it fresh every time.
    const cached = latest ? undefined : rows.get(key);
    if (cached !== undefined) return cached;
    if (listed !== undefined) {
      const row = listedRow(root, listed);
      if (!latest) remember(rows, key, row);
      return row;
    }
    const snapshot = await service.status({ root, runId });
    if (snapshot === undefined) return undefined;
    const runModels = await modelsFor(root, runId);
    const score = meanReadinessScore(snapshot.latestEvaluation?.scoreVector);
    const row: ApplicationRunInput = {
      runId: snapshot.runId,
      startedAt: snapshot.startedAt,
      authorModel: (runModels?.author.modelId ?? "").slice(0, maximumModelLength),
      criticModel: (runModels?.critic.modelId ?? "").slice(0, maximumModelLength),
      ...(runModels?.author.effort === undefined ? {} : { authorEffort: runModels.author.effort }),
      ...(runModels?.critic.effort === undefined ? {} : { criticEffort: runModels.critic.effort }),
      round: snapshot.round,
      state: snapshot.state,
      ...(score === undefined ? {} : { score }),
    };
    if (!latest) remember(rows, key, row);
    return row;
  }

  return async (root, application, latestRunId) => {
    const updatedAt = new Map(application.runs.map((run) => [run.id, run.updatedAt]));
    // Order the summaries first so only the newest runs are read.
    const newest = orderApplicationRuns(
      application.runs.map((run) => ({
        runId: run.id,
        startedAt: run.startedAt,
        authorModel: "",
        criticModel: "",
        round: 0,
        state: run.state,
      })),
      latestRunId,
    ).slice(0, maximumApplicationRuns);
    // Every run not already cached is read in one store call when the store can; a run it does
    // not return is read whole below.
    const uncached = newest.filter(
      (summary) =>
        summary.latest ||
        !rows.has(rowKey(root, summary.runId, updatedAt.get(summary.runId) ?? "")),
    );
    const listedRows =
      uncached.length === 0
        ? undefined
        : await service.readRunListRows?.({
            root,
            runIds: uncached.map((summary) => summary.runId),
          });
    const listed = new Map((listedRows ?? []).map((row) => [row.runId, row]));
    const rowsRead: (ApplicationRunInput | undefined)[] = new Array(newest.length);
    let next = 0;
    const readNext = async (): Promise<void> => {
      while (next < newest.length) {
        const index = next;
        next += 1;
        const summary = newest[index];
        if (summary === undefined) continue;
        rowsRead[index] = await rowFor(
          root,
          summary.runId,
          updatedAt.get(summary.runId) ?? "",
          summary.latest,
          listed.get(summary.runId),
        );
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(applicationRunReadConcurrency, newest.length) }, readNext),
    );
    const read = rowsRead.filter((row): row is ApplicationRunInput => row !== undefined);
    return (
      normalizeApplicationRuns(
        markChosenRun(orderApplicationRuns(read, latestRunId), application.chosenRun?.runId),
      ) ?? null
    );
  };
}
