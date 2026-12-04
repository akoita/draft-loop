import type { PostgresMigration } from "./migrations.js";

/**
 * Whether a member wants an email when a run waits for their approval (#3409). It lives on the
 * member's settings row, off by default, so erasing a member removes it with the rest of the row.
 */
export const approvalEmailMigration: PostgresMigration = {
  version: 64,
  name: "member approval email",
  sql: `
    ALTER TABLE member_settings
      ADD COLUMN approval_email BOOLEAN NOT NULL DEFAULT false;
  `,
};
