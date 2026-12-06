import { erasureDefinition, withErasureSteps } from "./erasure-redefinition.js";
import { factSuggestionsMigration } from "./fact-suggestions-migration.js";
import type { PostgresMigration } from "./migrations.js";

/**
 * Accomplishment ledgers (#3517): each ledger version as the JSON the application parsed, with
 * the columns its queries need.
 *
 * - A version is written once: no update path exists, and a profile version has one ledger.
 * - The ledger quotes candidate material: erasing a record removes its ledgers and erasing an
 *   organisation removes all of them. Both erasure functions are redefined from version 59 with
 *   the table added.
 */
const table = `
    CREATE TABLE accomplishment_ledger_versions (
      tenant_id TEXT NOT NULL DEFAULT current_setting('draft_loop.tenant_id', true)
        CHECK (tenant_id <> ''),
      workspace_id TEXT NOT NULL CHECK (length(workspace_id) BETWEEN 1 AND 256),
      ledger_id TEXT NOT NULL CHECK (length(ledger_id) BETWEEN 1 AND 200),
      version INTEGER NOT NULL CHECK (version > 0),
      profile_id TEXT NOT NULL CHECK (length(profile_id) BETWEEN 1 AND 200),
      profile_version INTEGER NOT NULL CHECK (profile_version > 0),
      ledger JSONB NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, workspace_id, ledger_id, version)
    );
    CREATE UNIQUE INDEX accomplishment_ledger_versions_profile
      ON accomplishment_ledger_versions (tenant_id, workspace_id, profile_id, profile_version DESC);
    ALTER TABLE accomplishment_ledger_versions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accomplishment_ledger_versions FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON accomplishment_ledger_versions
      USING (tenant_id = current_setting('draft_loop.tenant_id', true))
      WITH CHECK (tenant_id = current_setting('draft_loop.tenant_id', true));
`;

const recordErasure = withErasureSteps(
  erasureDefinition(factSuggestionsMigration.sql, "erase_candidate_record"),
  "            ['fact_suggestions', 'workspace_id = $2'],",
  ["            ['accomplishment_ledger_versions', 'workspace_id = $2'],"],
);

const tenantErasure = withErasureSteps(
  erasureDefinition(factSuggestionsMigration.sql, "erase_tenant_remainder"),
  "            'fact_suggestions',",
  ["            'accomplishment_ledger_versions',"],
);

export const accomplishmentLedgersMigration: PostgresMigration = {
  version: 67,
  name: "accomplishment ledgers",
  sql: `${table}
    DO $migration$
    BEGIN
      ${recordErasure}

      ${tenantErasure}
    END
    $migration$;
  `,
};
