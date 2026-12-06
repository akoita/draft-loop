import type { PostgresMigration } from "./migrations.js";

/**
 * The secret in each member's one-click unsubscribe link from the approval email (#3430). It is
 * random per settings row and only turns that email off, so a link stays valid in every message
 * the member already has. Erasing the member removes it with the rest of the row.
 */
export const approvalEmailUnsubscribeMigration: PostgresMigration = {
  version: 66,
  name: "approval email unsubscribe token",
  sql: `
    ALTER TABLE member_settings
      ADD COLUMN approval_email_unsubscribe TEXT NOT NULL
        DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  `,
};
