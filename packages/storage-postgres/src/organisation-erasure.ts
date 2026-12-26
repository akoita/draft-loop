import type { OrganisationClosure, OrganisationErasure } from "@draft-loop/storage/record-erasure";
import { activeRunStates } from "./record-erasure.js";
import type { SqlSession } from "./sql-client.js";

/**
 * One tenant's organisation erasure on Postgres (ADR 0011, D7). Reads run as the runtime role;
 * the final delete calls `erase_tenant_remainder`, which passes the immutability trigger.
 */
export function createOrganisationErasure(client: SqlSession): OrganisationErasure {
  return {
    close: async () =>
      client.transaction<OrganisationClosure>(async (executor) => {
        // Locks the row, so closing is serialized with membership changes and other closers.
        const [organisation] = await executor.query(
          `SELECT closing_at IS NOT NULL AS closing FROM organisations
           WHERE id = current_setting('draft_loop.tenant_id', true) FOR UPDATE`,
        );
        if (organisation === undefined) return { state: "missing" };
        if (organisation.closing === true) return { state: "closing", resumed: true };
        const active = await executor.query(
          `SELECT 1 FROM (
             SELECT DISTINCT ON (run_id) state FROM run_snapshots ORDER BY run_id, sequence DESC
           ) latest
           WHERE state = ANY($1::text[])
           LIMIT 1`,
          [activeRunStates],
        );
        if (active.length > 0) return { state: "run-active" };
        await executor.query(
          "UPDATE organisations SET closing_at = now() WHERE id = current_setting('draft_loop.tenant_id', true)",
        );
        // Readers in other organisations stop here, not when the rows go.
        await executor.query("DELETE FROM review_shares");
        return { state: "closing", resumed: false };
      }),

    isClosing: async () => {
      const rows = await client.transaction(
        (executor) =>
          executor.query(
            "SELECT 1 FROM organisations WHERE id = current_setting('draft_loop.tenant_id', true) AND closing_at IS NOT NULL",
          ),
        { readOnlySnapshot: true },
      );
      return rows.length > 0;
    },

    // A record is the hosted reference's configuration, `/tenants/<tenant>/workspaces/<id>`, or a
    // closing mark left by an interrupted erasure.
    listRecords: async () => {
      const rows = await client.query(
        `SELECT substr(workspace_ref, length(prefix) + 1) AS workspace_id
         FROM workspace_settings,
           LATERAL (SELECT '/tenants/' || current_setting('draft_loop.tenant_id', true)
             || '/workspaces/' AS prefix) AS reference
         WHERE name = 'workspace.json' AND starts_with(workspace_ref, prefix)
           AND strpos(substr(workspace_ref, length(prefix) + 1), '/') = 0
         UNION
         SELECT workspace_id FROM candidate_record_erasures
         ORDER BY workspace_id`,
      );
      return rows.map((row) => String(row.workspace_id));
    },

    eraseRemainder: async () => {
      return client.transaction(async (executor) => {
        const [row] = await executor.query("SELECT erase_tenant_remainder() AS removed");
        // The beta invite that created the organisation holds an email, so it goes too; the
        // account cap counts redeemed invites, so the seat is free again (#2501).
        const invites = await executor.query(
          "DELETE FROM beta_invites WHERE organisation_id = current_setting('draft_loop.tenant_id', true) RETURNING id",
        );
        // The day counters of model calls (#2487) hold only dates and numbers, under the tenant.
        const counters = await executor.query("DELETE FROM model_call_counts RETURNING day");
        // Its credit pack purchases (#2709) hold provider ids and numbers, under the tenant.
        const purchases = await executor.query(
          "DELETE FROM credit_purchases RETURNING checkout_id",
        );
        // Its activity row (#2538) holds only timestamps, keyed by the organisation.
        const activity = await executor.query(
          "DELETE FROM organisation_activity WHERE organisation_id = current_setting('draft_loop.tenant_id', true) RETURNING organisation_id",
        );
        return {
          rowsRemoved:
            Number(row?.removed ?? 0) +
            invites.length +
            counters.length +
            purchases.length +
            activity.length,
        };
      });
    },
  };
}
