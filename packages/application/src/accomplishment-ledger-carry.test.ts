import type { AccomplishmentLedger } from "@draft-loop/schemas/accomplishment-ledger";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";
import { requireAccomplishmentLedger } from "@draft-loop/storage/accomplishment-ledgers";
import { fixtureAccomplishmentLedger } from "@draft-loop/storage/accomplishment-ledgers-conformance";
import { describe, expect, it } from "vitest";

import { carriedAccomplishmentLedger } from "./accomplishment-ledger-carry.js";

// Fictional facts only.
const at = "2026-12-24T12:00:00.000Z";
const ledger = fixtureAccomplishmentLedger(2, 5);
const [entry] = ledger.entries;
const role = {
  id: entry?.roleFactIds[0],
  category: "employment",
  subjectId: entry?.subjectId,
  field: "role",
  value: "Engineer",
};
const phone = { id: "fact-phone", category: "contact", field: "phone", value: "555 0100" };
const record = (version: number, checksum: string, facts: readonly object[]) =>
  ({
    checksum,
    profile: { id: ledger.profile.id, version, facts },
  }) as unknown as CanonicalCandidateProfileVersionRecord;
const before = record(5, ledger.profile.checksum, [role, phone]);
const carry = (facts: readonly object[], from: AccomplishmentLedger = ledger) =>
  carriedAccomplishmentLedger(from, before, record(7, "b".repeat(64), facts), at);

describe("carriedAccomplishmentLedger", () => {
  it("follows the profile when a fact was added or one no entry rests on was corrected", () => {
    const named = {
      id: "fact-new",
      category: "project",
      subjectId: "s",
      field: "name",
      value: "A",
    };
    const carried = carry([role, { ...phone, value: "555 0199" }, named]);

    expect(requireAccomplishmentLedger(carried)).toMatchObject({
      version: ledger.version + 1,
      parentVersion: ledger.version,
      profile: { version: 7, checksum: "b".repeat(64) },
      entries: ledger.entries,
    });
  });

  it("stays behind when a fact an entry rests on was corrected or removed", () => {
    expect(carry([{ ...role, value: "Lead" }, phone])).toBeUndefined();
    expect(carry([phone])).toBeUndefined();
  });

  it("stays behind when the list was built from another version", () => {
    const older = { ...ledger, profile: { ...ledger.profile, version: 4 } };
    expect(carry([role, phone], older)).toBeUndefined();
  });
});
