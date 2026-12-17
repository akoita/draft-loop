import type { PostgresMigration } from "./migrations.js";

/**
 * A person who already holds an open or redeemed invite and joins the waitlist again gets an
 * "you already have access" email instead of nothing. These columns space and cap those emails
 * per invite, like the waitlist's confirmation emails. The previous release ignores them.
 */
export const betaInviteAccessNoteMigration: PostgresMigration = {
  version: 71,
  name: "beta invite access note",
  sql: `
    ALTER TABLE beta_invites ADD COLUMN access_note_sent_at TIMESTAMPTZ;
    ALTER TABLE beta_invites ADD COLUMN access_note_sends INTEGER NOT NULL DEFAULT 0
      CHECK (access_note_sends >= 0);
  `,
};
