import type { CanonicalCandidateProfile } from "@draft-loop/domain";
import { emptyFactUsageSettings, factUsageKey } from "@draft-loop/domain/fact-usage";
import { fixtureAccomplishmentLedger } from "@draft-loop/storage/accomplishment-ledgers-conformance";
import { describe, expect, it } from "vitest";

import { agentLedgerView } from "./agent-ledger-view.js";

// Fictional facts only.
const role = { id: "fact-role", category: "role", field: "role", value: "Lead engineer" } as const;
const salary = {
  id: "fact-salary",
  category: "employment-detail",
  field: "salary",
  value: "95,000 EUR",
} as const;
const profile = { facts: [role, salary] } as unknown as Pick<CanonicalCandidateProfile, "facts">;
const neverSaySalary = {
  ...emptyFactUsageSettings,
  facts: { [factUsageKey(salary)]: "never-say" as const },
};

const base = fixtureAccomplishmentLedger(1, 3);
const [first] = base.entries;
if (first === undefined) throw new Error("fixture has an entry");
const quoted = (value: string) => ({ ...first.action, value, excerpt: value });
const ledger = {
  ...base,
  entries: [
    first,
    { ...first, id: "a2", outcome: quoted("Raised to 95,000 EUR") },
    {
      ...first,
      id: "a3",
      consequence: {
        basis: "inferred" as const,
        value: "Trusted with pay",
        readsFrom: { entryIds: ["a2"], factIds: [] },
      },
    },
    { ...first, id: "a4", roleFactIds: ["fact-salary"] },
    { ...first, id: "a5" },
  ],
  patterns: [
    { id: "p1", kind: "through-line" as const, text: "Owns billing", entryIds: ["a1", "a5"] },
    { id: "p2", kind: "progression" as const, text: "Pay rises", entryIds: ["a1", "a2"] },
  ],
};

describe("the ledger an agent reads", () => {
  it("keeps everything when nothing is never-say", () => {
    expect(agentLedgerView(ledger, profile, emptyFactUsageSettings)).toEqual({
      ledger,
      withheld: 0,
    });
  });

  it("leaves out entries that quote, name or read from a never-say fact, and their patterns", () => {
    const view = agentLedgerView(ledger, profile, neverSaySalary);

    expect(view.ledger.entries.map((entry) => entry.id)).toEqual(["a1", "a5"]);
    expect(view.withheld).toBe(3);
    expect(view.ledger.patterns.map((pattern) => pattern.id)).toEqual(["p1"]);
    expect(JSON.stringify(view)).not.toContain("95,000");
  });
});
