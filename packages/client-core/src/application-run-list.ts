/**
 * The runs of the reviewed application, as the review screen lists them.
 *
 * The API reads each run's snapshot and recorded models. The list is read-only: it shows how each
 * model pair did on the same job.
 */
import type { ModelProfileEffort } from "@draft-loop/domain/model-profile";

export interface ApplicationRunRowView {
  readonly runId: string;
  readonly startedAt: string;
  /** The author's model id, or an empty string when the run recorded no models. */
  readonly authorModel: string;
  /** The critic's model id, or an empty string when the run recorded no models. */
  readonly criticModel: string;
  /** The reasoning level the author ran at, when the run used a model profile. */
  readonly authorEffort?: ModelProfileEffort;
  readonly criticEffort?: ModelProfileEffort;
  readonly round: number;
  readonly state: string;
  /** Mean of the latest readiness evaluation's dimension scores, 0 to 1; absent without one. */
  readonly score?: number;
  /** The application's newest run; exactly one row carries it. */
  readonly latest: boolean;
  /** The run whose draft the person chose for approval and export; at most one row carries it. */
  readonly chosen?: boolean;
}

/** The most runs the list shows. */
export const maximumApplicationRuns = 50;
/** One run before ordering: everything but the latest and chosen markers. */
export type ApplicationRunInput = Omit<ApplicationRunRowView, "latest" | "chosen">;

/** The rows with the chosen run marked; unchanged without a chosen run. */
export function markChosenRun(
  rows: readonly ApplicationRunRowView[],
  chosenRunId: string | undefined,
): readonly ApplicationRunRowView[] {
  if (chosenRunId === undefined) return rows;
  return rows.map((row) => (row.runId === chosenRunId ? { ...row, chosen: true } : row));
}

function startedTime(row: ApplicationRunInput): number {
  const time = Date.parse(row.startedAt);
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

/**
 * Newest start first, at most {@link maximumApplicationRuns} rows, with exactly one marked latest.
 *
 * The latest run is `latestRunId` when it is listed, as the application's own newest-run rule
 * chose it, and otherwise the first row. It leads its start time; other equal start times are
 * ordered by run id, descending.
 */
export function orderApplicationRuns(
  runs: readonly ApplicationRunInput[],
  latestRunId?: string,
): readonly ApplicationRunRowView[] {
  const latestId =
    latestRunId !== undefined && runs.some((run) => run.runId === latestRunId)
      ? latestRunId
      : undefined;
  const ordered = [...runs].sort((left, right) => {
    const byTime = startedTime(right) - startedTime(left);
    if (byTime !== 0 && !Number.isNaN(byTime)) return byTime;
    if (left.runId === latestId) return -1;
    if (right.runId === latestId) return 1;
    return left.runId < right.runId ? 1 : left.runId > right.runId ? -1 : 0;
  });
  const marked = latestId ?? ordered[0]?.runId;
  return ordered
    .slice(0, maximumApplicationRuns)
    .map((run) => ({ ...run, latest: run.runId === marked }));
}

/**
 * The mean of an evaluation's dimension scores, or `undefined` without any finite score in the
 * 0 to 1 range. Readiness has no single overall score, so the list shows this mean.
 */
export function meanReadinessScore(
  scores: Readonly<Record<string, number>> | null | undefined,
): number | undefined {
  const values = Object.values(scores ?? {}).filter(
    (value) => Number.isFinite(value) && value >= 0 && value <= 1,
  );
  if (values.length === 0) return undefined;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
