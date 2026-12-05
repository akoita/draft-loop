import type { PostgresMigration } from "./migrations.js";

/**
 * Whether a workspace accepts notes about work without a pull request (#3458): diagnosed causes,
 * setups and decisions. It lives on the intake row, on by default, so erasing the workspace removes
 * it with the row; turning it off lets only notes about shipped work through.
 */
export const workJournalWithoutPullRequestMigration: PostgresMigration = {
  version: 65,
  name: "work journal notes without a pull request",
  sql: `
    ALTER TABLE work_journal_intake
      ADD COLUMN accepts_without_pr BOOLEAN NOT NULL DEFAULT true;
  `,
};
