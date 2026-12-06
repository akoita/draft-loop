import {
  expectAccomplishmentLedgerStore,
  fixtureAccomplishmentLedger,
} from "@draft-loop/storage/accomplishment-ledgers-conformance";
import { describe, expect, it } from "vitest";
import { createTestSchema } from "./test-schema.js";

/** Set by the Postgres CI job and by developers with a local server; skipped without it. */
const connectionString = process.env.DRAFT_LOOP_TEST_POSTGRES_URL;

describe.runIf(connectionString !== undefined)("Postgres accomplishment ledgers", () => {
  const url = connectionString ?? "";

  it("keeps the store contract per tenant and survives a reopened pool", async () => {
    const { openTenancy, drop } = await createTestSchema(url, "accomplishment_ledgers");
    let tenancy = await openTenancy();
    try {
      await expectAccomplishmentLedgerStore(
        tenancy.forTenant("tenant-a").accomplishmentLedgers,
        tenancy.forTenant("tenant-b").accomplishmentLedgers,
      );
      await tenancy.close();
      tenancy = await openTenancy();
      const reopened = tenancy.forTenant("tenant-a").accomplishmentLedgers;
      expect(await reopened.newestForProfile("owner", "profile-1")).toEqual(
        fixtureAccomplishmentLedger(3, 5, { parentVersion: 2 }),
      );
    } finally {
      await tenancy.close();
      await drop();
    }
  });
});
