import type { PostgresMigration } from "./migrations.js";

/**
 * Corrected accomplishment ledger versions (#3529). A candidate's corrections save a new version
 * of the ledger for the same profile version, naming the version it corrects. Only built
 * versions (no parent) stay one per profile version, so two builds of one review still collide.
 */
export const accomplishmentLedgerCorrectionsMigration: PostgresMigration = {
  version: 68,
  name: "accomplishment ledger corrections",
  sql: `
    ALTER TABLE accomplishment_ledger_versions
      ADD COLUMN parent_version INTEGER CHECK (parent_version > 0 AND parent_version < version);
    DROP INDEX accomplishment_ledger_versions_profile;
    CREATE UNIQUE INDEX accomplishment_ledger_versions_built
      ON accomplishment_ledger_versions (tenant_id, workspace_id, profile_id, profile_version)
      WHERE parent_version IS NULL;
    CREATE INDEX accomplishment_ledger_versions_profile
      ON accomplishment_ledger_versions
        (tenant_id, workspace_id, profile_id, profile_version DESC, version DESC);
  `,
};
