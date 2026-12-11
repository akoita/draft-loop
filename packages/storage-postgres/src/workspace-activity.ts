import {
  requireWorkspaceActivityInput,
  type WorkspaceActivityEvent,
  type WorkspaceActivityKind,
  type WorkspaceActivityStore,
  workspaceActivityRetentionMs,
} from "@draft-loop/storage/workspace-activity";
import type { SqlSession } from "./sql-client.js";

const retentionSeconds = Math.round(workspaceActivityRetentionMs / 1000);

function eventOf(row: Record<string, unknown>): WorkspaceActivityEvent {
  const created = row.created_at;
  return {
    sequence: Number(row.sequence),
    workspaceId: String(row.workspace_id),
    kind: String(row.kind) as WorkspaceActivityKind,
    actor:
      row.actor_kind === "agent"
        ? { kind: "agent", clientId: row.actor_client === null ? null : String(row.actor_client) }
        : row.actor_kind === "person"
          ? { kind: "person" }
          : { kind: "service" },
    runId: row.run_id === null ? null : String(row.run_id),
    applicationId: row.application_id === null ? null : String(row.application_id),
    createdAt:
      created instanceof Date ? created.toISOString() : new Date(String(created)).toISOString(),
  };
}

/** One tenant's workspace activity on Postgres; row-level security confines it to the tenant. */
export function createWorkspaceActivityStore(client: SqlSession): WorkspaceActivityStore {
  return {
    append: async (input) => {
      const event = requireWorkspaceActivityInput(input);
      await client.transaction(async (executor) => {
        // Old rows go as new ones arrive, so the feed needs no sweeper of its own.
        await executor.query(
          `DELETE FROM workspace_activity
            WHERE created_at < now() - make_interval(secs => $1)`,
          [retentionSeconds],
        );
        await executor.query(
          `INSERT INTO workspace_activity
             (workspace_id, kind, actor_kind, actor_client, run_id, application_id)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            event.workspaceId,
            event.kind,
            event.actor.kind,
            event.actor.kind === "agent" ? event.actor.clientId : null,
            event.runId,
            event.applicationId,
          ],
        );
      });
    },
    listAfter: async (workspaceId, after, limit) => {
      if (after === null) {
        const [row] = await client.query(
          "SELECT COALESCE(max(sequence), 0) AS sequence FROM workspace_activity",
        );
        return { events: [], cursor: Number(row?.sequence ?? 0) };
      }
      const rows = await client.query(
        `SELECT sequence, workspace_id, kind, actor_kind, actor_client, run_id, application_id,
                created_at
           FROM workspace_activity
          WHERE workspace_id = $1 AND sequence > $2
          ORDER BY sequence
          LIMIT $3`,
        [workspaceId, after, Math.max(0, limit)],
      );
      const events = rows.map(eventOf);
      return { events, cursor: events.at(-1)?.sequence ?? after };
    },
  };
}
