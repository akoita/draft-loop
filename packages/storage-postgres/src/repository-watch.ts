import type { PostgresSchemaOptions } from "./postgres-storage.js";
import { createSqlPool, requireTenantId } from "./sql-client.js";

/**
 * Finds the workspaces whose code repositories are due for their daily check (#4213). Settings are
 * read one organisation at a time, as that organisation, so row-level security still applies.
 */
export interface RepositoryWatchDirectory {
  /** Organisations a member used since `since`, at most `limit`. */
  readonly organisationsActiveSince: (since: Date, limit: number) => Promise<readonly string[]>;
  /** An organisation's workspaces with reading on that no check has seen on or after `day`. */
  readonly workspacesDue: (organisationId: string, day: string) => Promise<readonly string[]>;
  readonly close: () => Promise<void>;
}

/** Opens a small pool for the check; the caller closes it. */
export function createPostgresRepositoryWatch(
  options: PostgresSchemaOptions,
): RepositoryWatchDirectory {
  const pool = createSqlPool({ ...options, maxConnections: options.maxConnections ?? 1 });
  return {
    organisationsActiveSince: async (since, limit) => {
      const rows = await pool.query(
        `SELECT organisation_id FROM organisation_activity WHERE last_active_at >= $1
         ORDER BY last_active_at DESC, organisation_id LIMIT $2`,
        [since.toISOString(), limit],
      );
      return rows.map((row) => String(row.organisation_id));
    },
    workspacesDue: async (organisationId, day) => {
      const rows = await pool.forTenant(requireTenantId(organisationId)).query(
        `SELECT substr(workspace_ref, length(prefix) + 1) AS workspace_id
           FROM workspace_settings,
             LATERAL (SELECT '/tenants/' || current_setting('draft_loop.tenant_id', true)
               || '/workspaces/' AS prefix) AS reference
          WHERE name = 'career-repositories.json' AND starts_with(workspace_ref, prefix)
            AND strpos(substr(workspace_ref, length(prefix) + 1), '/') = 0
            AND content::jsonb ->> 'enabled' = 'true'
            AND COALESCE(content::jsonb ->> 'checkedAt', '') < $1
          ORDER BY workspace_id`,
        [day],
      );
      return rows.map((row) => String(row.workspace_id));
    },
    close: () => pool.close(),
  };
}
