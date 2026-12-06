import type { AccomplishmentLedger } from "@draft-loop/schemas/accomplishment-ledger";
import {
  type AccomplishmentLedgerStore,
  duplicateAccomplishmentLedger,
  requireAccomplishmentLedger,
} from "@draft-loop/storage/accomplishment-ledgers";
import type { SqlSession } from "./sql-client.js";

function ledgerOf(row: Record<string, unknown>): AccomplishmentLedger {
  const value = typeof row.ledger === "string" ? JSON.parse(row.ledger) : row.ledger;
  return requireAccomplishmentLedger(value);
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "23505";
}

/** One tenant's accomplishment ledgers on Postgres; row-level security confines them. */
export function createAccomplishmentLedgerStore(client: SqlSession): AccomplishmentLedgerStore {
  const one = async (sql: string, values: readonly unknown[]) => {
    const [row] = await client.query(sql, values);
    return row === undefined ? undefined : ledgerOf(row);
  };
  return {
    insert: async (workspaceId, input) => {
      const ledger = requireAccomplishmentLedger(input);
      try {
        await client.query(
          `INSERT INTO accomplishment_ledger_versions
             (workspace_id, ledger_id, version, parent_version, profile_id, profile_version,
              ledger, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
          [
            workspaceId,
            ledger.id,
            ledger.version,
            ledger.parentVersion ?? null,
            ledger.profile.id,
            ledger.profile.version,
            JSON.stringify(ledger),
            ledger.createdAt,
          ],
        );
      } catch (error) {
        if (isUniqueViolation(error)) throw duplicateAccomplishmentLedger();
        throw error;
      }
    },
    get: (workspaceId, ledgerId, version) =>
      one(
        `SELECT ledger FROM accomplishment_ledger_versions
         WHERE workspace_id = $1 AND ledger_id = $2 AND version = $3`,
        [workspaceId, ledgerId, version],
      ),
    forProfileVersion: (workspaceId, profileId, profileVersion) =>
      one(
        `SELECT ledger FROM accomplishment_ledger_versions
         WHERE workspace_id = $1 AND profile_id = $2 AND profile_version = $3
         ORDER BY version DESC LIMIT 1`,
        [workspaceId, profileId, profileVersion],
      ),
    newestForProfile: (workspaceId, profileId) =>
      one(
        `SELECT ledger FROM accomplishment_ledger_versions
         WHERE workspace_id = $1 AND profile_id = $2
         ORDER BY profile_version DESC, version DESC LIMIT 1`,
        [workspaceId, profileId],
      ),
  };
}
