import { describe, expect, it } from "vitest";

import { createPostgresRepositoryWatch } from "./repository-watch.js";
import { createTestSchema, runtimeRoleUrl } from "./test-schema.js";

/** Set by the CI `Server storage` job and by developers with a local server; skipped otherwise. */
const connectionString = process.env.DRAFT_LOOP_TEST_POSTGRES_URL;

describe.runIf(connectionString !== undefined)("Postgres repository watch (#4213)", () => {
  const url = connectionString ?? "";

  it("names the workspaces of one organisation that are on and not checked today", async () => {
    const schema = await createTestSchema(url, "repository_watch");
    const watch = createPostgresRepositoryWatch({
      connectionString: runtimeRoleUrl(url),
      schema: schema.schema,
    });
    try {
      await schema.admin.query(
        `INSERT INTO organisation_activity (organisation_id, last_active_at) VALUES
           ('org-a', '2026-11-16T09:00:00Z'), ('org-old', '2026-10-01T09:00:00Z')`,
      );
      for (const [tenant, workspace, content] of [
        ["org-a", "never", { enabled: true }],
        ["org-a", "yesterday", { enabled: true, checkedAt: "2026-11-15T23:59:00.000Z" }],
        ["org-a", "today", { enabled: true, checkedAt: "2026-11-16T00:01:00.000Z" }],
        ["org-a", "off", { enabled: false }],
        ["org-b", "elsewhere", { enabled: true }],
      ] as const) {
        await schema.admin.query(
          `INSERT INTO workspace_settings (tenant_id, workspace_ref, name, content)
           VALUES ($1, $2, 'career-repositories.json', $3)`,
          [tenant, `/tenants/${tenant}/workspaces/${workspace}`, JSON.stringify(content)],
        );
      }
      await expect(
        watch.organisationsActiveSince(new Date("2026-11-01T00:00:00Z"), 10),
      ).resolves.toEqual(["org-a"]);
      await expect(watch.workspacesDue("org-a", "2026-11-16")).resolves.toEqual([
        "never",
        "yesterday",
      ]);
    } finally {
      await watch.close();
      await schema.drop();
    }
  });
});
