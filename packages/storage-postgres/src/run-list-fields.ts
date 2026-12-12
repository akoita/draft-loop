import type { RunListFields, RunListFieldsPort } from "@draft-loop/storage/run-list-fields";
import type { SqlRow, SqlSession } from "./sql-client.js";

const runKeyPrefix = "draft-loop:orchestration:run:";

/**
 * Postgres reads each run's snapshot and context once, server-side, and returns only the fields
 * a run list shows. `OFFSET 0` keeps each cast from being repeated for every field taken from it.
 */
const runListFieldsQuery = `
  SELECT snapshot.value->>'runId' AS run_id,
         snapshot.value->>'state' AS state,
         snapshot.value->>'round' AS round,
         snapshot.value->>'startedAt' AS started_at,
         (snapshot.value->'latestEvaluation'->'scoreVector')::text AS score_vector,
         (context.value->'modelConfiguration')::text AS model_configuration
    FROM run_state_entries entry
    CROSS JOIN LATERAL (SELECT entry.value::jsonb AS value OFFSET 0) snapshot
    LEFT JOIN context_snapshots stored_context
      ON stored_context.id = snapshot.value->>'contextSnapshotId'
    LEFT JOIN LATERAL (SELECT stored_context.payload_json::jsonb AS value OFFSET 0) context
      ON stored_context.id IS NOT NULL
   WHERE entry.key = ANY($1::text[])`;

const parsedOrNull = (value: unknown): RunListFields["scoreVector"] =>
  value === null || value === undefined
    ? null
    : (JSON.parse(String(value)) as RunListFields["scoreVector"]);

function fieldsFromRow(row: SqlRow): RunListFields | undefined {
  const round = Number(row.round);
  if (typeof row.run_id !== "string" || typeof row.state !== "string") return undefined;
  if (typeof row.started_at !== "string" || !Number.isInteger(round)) return undefined;
  return {
    runId: row.run_id,
    state: row.state,
    round,
    startedAt: row.started_at,
    scoreVector: parsedOrNull(row.score_vector),
    modelConfiguration: parsedOrNull(row.model_configuration),
  };
}

/** The run list's fields for the tenant's named runs, in one query. */
export function createRunListFields(client: SqlSession): RunListFieldsPort {
  return {
    readRunListFields: async (runIds) => {
      if (runIds.length === 0) return [];
      const rows = await client.query(runListFieldsQuery, [
        runIds.map((runId) => `${runKeyPrefix}${runId}`),
      ]);
      return rows.flatMap((row) => fieldsFromRow(row) ?? []);
    },
  };
}
