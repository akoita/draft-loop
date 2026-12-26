import { erasureDefinition, withErasureSteps } from "./erasure-redefinition.js";
import type { PostgresMigration } from "./migrations.js";
import { passageVectorsMigration } from "./passage-vectors-migration.js";

/**
 * Shared reviews: the frozen, filtered copy of a review that other signed-in accounts may read.
 *
 * - The table uses row-level security like every other, so only the owning tenant's transactions
 *   read or change a share.
 * - A reader's tenant never reaches the owner's rows. `read_shared_review` is the one cross-tenant
 *   read: a `SECURITY DEFINER` function that checks the link, its expiry and the reader, and
 *   answers the stored copy alone, never whose tenant or record it came from.
 * - `delete_expired_review_shares` removes copies past their date, whichever tenant they are in.
 * - Erasing the record or the organisation deletes its shares: both erasure functions are
 *   redefined from version 72 with the table added.
 */
const table = `
    CREATE TABLE review_shares (
      tenant_id TEXT NOT NULL DEFAULT current_setting('draft_loop.tenant_id', true)
        CHECK (tenant_id <> ''),
      workspace_id TEXT NOT NULL CHECK (length(workspace_id) BETWEEN 1 AND 256),
      run_id TEXT NOT NULL CHECK (length(run_id) BETWEEN 1 AND 256),
      token TEXT NOT NULL UNIQUE CHECK (token ~ '^[A-Za-z0-9_-]{43}$'),
      shared_by TEXT NOT NULL CHECK (length(shared_by) BETWEEN 1 AND 128),
      audience TEXT NOT NULL CHECK (audience IN ('selected', 'all')),
      emails TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(emails) <= 50),
      copy JSONB NOT NULL,
      copied_at TIMESTAMPTZ NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      PRIMARY KEY (tenant_id, workspace_id, run_id)
    );
    CREATE INDEX review_shares_expiry ON review_shares (expires_at);
    ALTER TABLE review_shares ENABLE ROW LEVEL SECURITY;
    ALTER TABLE review_shares FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON review_shares
      USING (tenant_id = current_setting('draft_loop.tenant_id', true))
      WITH CHECK (tenant_id = current_setting('draft_loop.tenant_id', true));
`;

const functions = `
      -- The migrating role owns both functions, which read across tenants as that role.
      EXECUTE format(
        'CREATE POLICY shared_reading ON review_shares TO %I USING (true) WITH CHECK (true)',
        current_user
      );
      -- The person who shared may open their own link, as their readers do.
      EXECUTE format($template$
        CREATE FUNCTION %1$I.read_shared_review(
          share_token TEXT, reader_email TEXT, reader_member TEXT
        ) RETURNS TABLE (copy JSONB, copied_at TIMESTAMPTZ, expires_at TIMESTAMPTZ)
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = %1$I, pg_temp
        AS $function$
          SELECT s.copy, s.copied_at, s.expires_at FROM %1$I.review_shares s
            WHERE s.token = share_token AND s.expires_at > now()
              AND (
                s.audience = 'all'
                OR s.emails @> ARRAY[reader_email]
                OR (s.tenant_id = current_setting('draft_loop.tenant_id', true)
                  AND s.shared_by = reader_member)
              )
        $function$
      $template$, current_schema());
      EXECUTE format(
        'REVOKE ALL ON FUNCTION %I.read_shared_review(TEXT, TEXT, TEXT) FROM PUBLIC',
        current_schema()
      );
      EXECUTE format($template$
        CREATE FUNCTION %1$I.delete_expired_review_shares() RETURNS BIGINT
        LANGUAGE sql SECURITY DEFINER SET search_path = %1$I, pg_temp
        AS $function$
          WITH expired AS (
            DELETE FROM %1$I.review_shares s WHERE s.expires_at <= now() RETURNING 1
          )
          SELECT count(*) FROM expired
        $function$
      $template$, current_schema());
      EXECUTE format(
        'REVOKE ALL ON FUNCTION %I.delete_expired_review_shares() FROM PUBLIC',
        current_schema()
      );
`;

const recordErasure = withErasureSteps(
  erasureDefinition(passageVectorsMigration.sql, "erase_candidate_record"),
  "            ['workspace_activity', 'workspace_id = $2'],",
  ["            ['review_shares', 'workspace_id = $2'],"],
);

const tenantErasure = withErasureSteps(
  erasureDefinition(passageVectorsMigration.sql, "erase_tenant_remainder"),
  "            'workspace_activity',",
  ["            'review_shares',"],
);

export const reviewSharesMigration: PostgresMigration = {
  version: 73,
  name: "shared reviews",
  sql: `${table}
    DO $migration$
    BEGIN
      ${functions}

      ${recordErasure}

      ${tenantErasure}
    END
    $migration$;
  `,
};

/** Lets the runtime role read a shared copy and drop expired ones through the functions alone. */
export function reviewShareGrants(schema: string, role: string): readonly string[] {
  return [
    `GRANT EXECUTE ON FUNCTION ${schema}.read_shared_review(TEXT, TEXT, TEXT) TO ${role}`,
    `GRANT EXECUTE ON FUNCTION ${schema}.delete_expired_review_shares() TO ${role}`,
  ];
}
