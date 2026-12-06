import { expectWorkspaceActivityStore } from "@draft-loop/storage/workspace-activity-conformance";
import { describe, it } from "vitest";
import { createTestSchema } from "./test-schema.js";

/** Set by the Postgres CI job and by developers with a local server; skipped without it. */
const connectionString = process.env.DRAFT_LOOP_TEST_POSTGRES_URL;

describe.runIf(connectionString !== undefined)("Postgres workspace activity", () => {
  const url = connectionString ?? "";

  it("meets the store's conformance suite, per tenant", async () => {
    const { openTenancy, drop } = await createTestSchema(url, "workspace_activity");
    const tenancy = await openTenancy();
    try {
      await expectWorkspaceActivityStore(
        tenancy.forTenant("tenant-a").workspaceActivity,
        tenancy.forTenant("tenant-b").workspaceActivity,
      );
    } finally {
      await tenancy.close();
      await drop();
    }
  });
});
