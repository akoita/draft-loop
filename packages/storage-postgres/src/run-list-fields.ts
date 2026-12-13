import type { RunListFields, RunListFieldsPort } from "@draft-loop/storage/run-list-fields";
import type { SqlRow, SqlSession } from "./sql-client.js";

/**
 * The list fields a run's snapshots and context would otherwise be parsed for, kept beside the
 * run's other orchestration keys, so erasing or archiving the run covers it too. Its `updatedAt`
 * names the snapshot its score came from; the models never change.
 */
const listEntryPrefix = "draft-loop:orchestration:list:";

interface ListEntry {
  readonly updatedAt: string;
  readonly scoreVector: RunListFields["scoreVector"];
  readonly modelConfiguration: RunListFields["modelConfiguration"];
}

/**
 * Each named run's newest snapshot row, as columns, with its kept list entry. Only when the
 * entry is missing or older than that row does Postgres parse the row's payload for the score,
 * and only without kept models does it parse the context: a run is parsed once, not per open.
 */
const runListFieldsQuery = `
  WITH entries AS (
    SELECT newest.run_id, newest.state, newest.round, newest.started_at, newest.updated_at,
           newest.payload_json, newest.context_snapshot_id, entry.value::json AS entry
      FROM unnest($1::text[]) AS requested(run_id)
      CROSS JOIN LATERAL (
        SELECT run_id, state, round, started_at, updated_at, payload_json, context_snapshot_id
          FROM run_snapshots
         WHERE run_id = requested.run_id
         ORDER BY sequence DESC
         LIMIT 1
      ) newest
      LEFT JOIN run_state_entries entry ON entry.key = $2 || newest.run_id
  )
  SELECT entries.run_id, entries.state, entries.round, entries.started_at, entries.updated_at,
         (entries.entry ->> 'updatedAt') IS NOT DISTINCT FROM entries.updated_at AS fresh,
         entries.entry IS NOT NULL AND entries.entry -> 'modelConfiguration' IS NOT NULL
           AND json_typeof(entries.entry -> 'modelConfiguration') <> 'null' AS models_kept,
         CASE WHEN (entries.entry ->> 'updatedAt') IS NOT DISTINCT FROM entries.updated_at
              THEN (entries.entry -> 'scoreVector')::text
              ELSE (entries.payload_json::jsonb -> 'latestEvaluation' -> 'scoreVector')::text
         END AS score_vector,
         COALESCE(
           NULLIF((entries.entry -> 'modelConfiguration')::text, 'null'),
           (SELECT (context.payload_json::jsonb -> 'modelConfiguration')::text
              FROM context_snapshots context
             WHERE context.id = entries.context_snapshot_id)
         ) AS model_configuration
    FROM entries`;

const keepEntry = `
  INSERT INTO run_state_entries (key, value) VALUES ($1, $2)
  ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;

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

/**
 * The run list's fields for the tenant's named runs, in one query. A run read from its payloads
 * keeps an entry for the next read; a failed write only costs that next read the same parse.
 */
export function createRunListFields(client: SqlSession): RunListFieldsPort {
  return {
    readRunListFields: async (runIds) => {
      if (runIds.length === 0) return [];
      const rows = await client.query(runListFieldsQuery, [[...runIds], listEntryPrefix]);
      const fields: RunListFields[] = [];
      for (const row of rows) {
        const read = fieldsFromRow(row);
        if (read === undefined) continue;
        fields.push(read);
        if (row.fresh === true && row.models_kept === true) continue;
        const entry: ListEntry = {
          updatedAt: String(row.updated_at),
          scoreVector: read.scoreVector,
          modelConfiguration: read.modelConfiguration,
        };
        try {
          await client.query(keepEntry, [`${listEntryPrefix}${read.runId}`, JSON.stringify(entry)]);
        } catch {
          // The entry only saves work: the fields read are right without it.
        }
      }
      return fields;
    },
  };
}
