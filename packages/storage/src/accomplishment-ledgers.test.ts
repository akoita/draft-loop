import { describe, expect, it } from "vitest";

import {
  accomplishmentLedgerIsStale,
  createMemoryAccomplishmentLedgerStore,
} from "./accomplishment-ledgers.js";
import {
  expectAccomplishmentLedgerStore,
  fixtureAccomplishmentLedger,
} from "./accomplishment-ledgers-conformance.js";

describe("memory accomplishment ledger store", () => {
  it("keeps the store contract", async () => {
    await expectAccomplishmentLedgerStore(
      createMemoryAccomplishmentLedgerStore(),
      createMemoryAccomplishmentLedgerStore(),
    );
  });

  it("calls a ledger stale once its profile has a newer version", () => {
    const ledger = fixtureAccomplishmentLedger(1, 3);
    expect(accomplishmentLedgerIsStale(ledger, 3)).toBe(false);
    expect(accomplishmentLedgerIsStale(ledger, 4)).toBe(true);
  });
});
