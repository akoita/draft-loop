import { emptyFactUsageSettings } from "@draft-loop/domain/fact-usage";
import { fixtureAccomplishmentLedger } from "@draft-loop/storage/accomplishment-ledgers-conformance";
import { describe, expect, it } from "vitest";

import {
  accomplishmentLedgerEntryUsable,
  applyAccomplishmentLedgerCorrections,
} from "./accomplishment-ledger-corrections.js";
import { agentLedgerView } from "./agent-ledger-view.js";

const at = "2026-12-06T12:00:00.000Z";

describe("correcting an accomplishment ledger", () => {
  it("saves the candidate's words as the next version of the same profile version", () => {
    const ledger = fixtureAccomplishmentLedger(2, 5);
    const next = applyAccomplishmentLedgerCorrections(
      ledger,
      [
        { kind: "correct", entryId: "a1", field: "outcome", value: "Invoices went out same day" },
        { kind: "part", entryId: "a1", part: "owned" },
      ],
      at,
    );
    expect(next).toMatchObject({
      version: 3,
      parentVersion: 2,
      createdAt: at,
      profile: ledger.profile,
    });
    expect(next.entries[0]?.outcome).toEqual({
      basis: "stated",
      value: "Invoices went out same day",
      statedAt: at,
    });
    expect(next.entries[0]?.part).toEqual({ basis: "stated", value: "owned", statedAt: at });
    expect(next.entries[0]?.action).toEqual(ledger.entries[0]?.action);
    expect(next.entries[0]?.review).toEqual({ wrong: false, reviewedAt: at });
  });

  it("marks an entry wrong or never-say without removing it", () => {
    const ledger = fixtureAccomplishmentLedger(1, 3);
    const wrong = applyAccomplishmentLedgerCorrections(
      ledger,
      [{ kind: "wrong", entryId: "a1", wrong: true }],
      at,
    );
    expect(wrong.entries).toHaveLength(1);
    expect(accomplishmentLedgerEntryUsable(wrong.entries[0] as never)).toBe(false);
    const neverSay = applyAccomplishmentLedgerCorrections(
      ledger,
      [{ kind: "usage", entryId: "a1", usage: "never-say" }],
      at,
    );
    expect(agentLedgerView(neverSay, { facts: [] }, emptyFactUsageSettings).withheld).toBe(1);
    const cleared = applyAccomplishmentLedgerCorrections(
      neverSay,
      [{ kind: "usage", entryId: "a1", usage: null }],
      at,
    );
    expect(cleared.entries[0]?.review).toEqual({ wrong: false, reviewedAt: at });
    expect(agentLedgerView(cleared, { facts: [] }, emptyFactUsageSettings).withheld).toBe(0);
  });

  it("refuses an unknown entry", () => {
    expect(() =>
      applyAccomplishmentLedgerCorrections(
        fixtureAccomplishmentLedger(1, 3),
        [{ kind: "wrong", entryId: "nope", wrong: true }],
        at,
      ),
    ).toThrow(expect.objectContaining({ code: "unknown_entry" }));
  });
});
