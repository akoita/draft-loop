/**
 * How much space one record takes, by table: row counts and stored bytes only, never content. The
 * bytes are what Postgres keeps after compression, read without loading any value.
 */
import { type RecordArchiveTable, recordArchiveTables } from "@draft-loop/schemas/record-archive";
import type { RecordStorageSizes } from "@draft-loop/storage/record-archive";

import { type RecordRowsRequest, recordArchiveTableQuery, recordScope } from "./record-archive.js";
import type { SqlSession } from "./sql-client.js";

export function createRecordSizes(client: SqlSession) {
  return {
    readRecordSizes: (request: RecordRowsRequest): Promise<RecordStorageSizes> =>
      client.transaction(
        async (executor) => {
          const scope = await recordScope(executor, request);
          const columns = new Map<string, string[]>();
          for (const row of await executor.query(
            `SELECT table_name, column_name FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = ANY($1::text[])`,
            [recordArchiveTables],
          )) {
            const table = String(row.table_name);
            columns.set(table, [...(columns.get(table) ?? []), String(row.column_name)]);
          }
          const sizes: Partial<Record<RecordArchiveTable, { rows: number; bytes: number }>> = {};
          for (const table of recordArchiveTables) {
            const names = columns.get(table);
            if (names === undefined) continue;
            const [text, parameters] = recordArchiveTableQuery(table, scope);
            const bytes = names
              .map((name) => `COALESCE(pg_column_size(t."${name}"), 0)`)
              .join(" + ");
            const [row] = await executor.query(
              `SELECT count(*)::text AS rows, COALESCE(sum(${bytes}), 0)::text AS bytes
               FROM (${text}) AS t`,
              parameters,
            );
            const rows = Number(row?.rows ?? 0);
            if (rows > 0) sizes[table] = { rows, bytes: Number(row?.bytes) };
          }
          return sizes;
        },
        { readOnlySnapshot: true },
      ),
  };
}
