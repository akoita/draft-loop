import { accomplishmentLedgersMigration } from "./accomplishment-ledgers-migration.js";
import { erasureDefinition, withErasureSteps } from "./erasure-redefinition.js";
import type { PostgresMigration } from "./migrations.js";

/**
 * Workspace activity (#3559): what an agent or the worker did to a workspace's runs, read by open
 * web tabs after a cursor. A row holds ids, a kind and who acted, never candidate material, and
 * rows older than seven days are removed as new ones arrive. Erasing a record or an organisation
 * removes its rows: both erasure functions are redefined from version 67 with the table added.
 */
const table = `
    CREATE TABLE workspace_activity (
      tenant_id TEXT NOT NULL DEFAULT current_setting('draft_loop.tenant_id', true)
        CHECK (tenant_id <> ''),
      sequence BIGSERIAL NOT NULL,
      workspace_id TEXT NOT NULL CHECK (length(workspace_id) BETWEEN 1 AND 256),
      kind TEXT NOT NULL CHECK (kind ~ '^[a-z][a-z_]{0,63}$'),
      actor_kind TEXT NOT NULL CHECK (actor_kind IN ('agent', 'service')),
      actor_client TEXT CHECK (length(actor_client) BETWEEN 1 AND 256),
      run_id TEXT CHECK (length(run_id) BETWEEN 1 AND 256),
      application_id TEXT CHECK (length(application_id) BETWEEN 1 AND 256),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (tenant_id, sequence)
    );
    CREATE INDEX workspace_activity_workspace
      ON workspace_activity (tenant_id, workspace_id, sequence);
    CREATE INDEX workspace_activity_age ON workspace_activity (tenant_id, created_at);
    ALTER TABLE workspace_activity ENABLE ROW LEVEL SECURITY;
    ALTER TABLE workspace_activity FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON workspace_activity
      USING (tenant_id = current_setting('draft_loop.tenant_id', true))
      WITH CHECK (tenant_id = current_setting('draft_loop.tenant_id', true));
`;

const recordErasure = withErasureSteps(
  erasureDefinition(accomplishmentLedgersMigration.sql, "erase_candidate_record"),
  "            ['accomplishment_ledger_versions', 'workspace_id = $2'],",
  ["            ['workspace_activity', 'workspace_id = $2'],"],
);

const tenantErasure = withErasureSteps(
  erasureDefinition(accomplishmentLedgersMigration.sql, "erase_tenant_remainder"),
  "            'accomplishment_ledger_versions',",
  ["            'workspace_activity',"],
);

export const workspaceActivityMigration: PostgresMigration = {
  version: 69,
  name: "workspace activity",
  sql: `${table}
    DO $migration$
    BEGIN
      ${recordErasure}

      ${tenantErasure}
    END
    $migration$;
  `,
};
