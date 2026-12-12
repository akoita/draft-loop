import type { AuditEvent } from "./ports/history.js";

type JsonValue = AuditEvent["payload"];

/**
 * The few fields a run list shows for one run, read without loading the run. A run's stored
 * snapshot carries its whole execution history and can hold megabytes, so a list of many runs
 * asks the store for these fields alone.
 */
export interface RunListFields {
  readonly runId: string;
  readonly state: string;
  readonly round: number;
  readonly startedAt: string;
  /** The latest readiness evaluation's score vector, or `null` before the first evaluation. */
  readonly scoreVector: JsonValue | null;
  /** The run's recorded model configuration, or `null` when its context is missing. */
  readonly modelConfiguration: JsonValue | null;
}

/** An optional store reader; a store without it leaves the list to read each run whole. */
export interface RunListFieldsPort {
  /** The fields of each named run the store holds; unknown runs are left out. */
  readonly readRunListFields: (runIds: readonly string[]) => Promise<readonly RunListFields[]>;
}
