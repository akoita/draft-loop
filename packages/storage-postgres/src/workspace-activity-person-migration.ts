import type { PostgresMigration } from "./migrations.js";

/**
 * Workspace activity from the person's own session (#3776): a change made in one tab or device
 * reaches the others, so the actor check also allows `person`. Only the check widens; the previous
 * release reads a `person` row as the service's.
 */
export const workspaceActivityPersonMigration: PostgresMigration = {
  version: 70,
  name: "workspace activity person actor",
  sql: `
    ALTER TABLE workspace_activity
      DROP CONSTRAINT workspace_activity_actor_kind_check;
    ALTER TABLE workspace_activity
      ADD CONSTRAINT workspace_activity_actor_kind_check
      CHECK (actor_kind IN ('agent', 'service', 'person'));
  `,
};
