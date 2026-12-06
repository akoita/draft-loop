import { describe, expect, it } from "vitest";

import {
  missingSelectionEntryCode,
  missingSelectionEntryFindings,
} from "./author-selection-presence.js";

// Fictional accomplishments and drafts only.
const entry = (id: string, value: string) =>
  ({ id, action: { basis: "inferred", value, readsFrom: {} } }) as never;

const draft = (text: string) => ({
  sections: [{ id: "s", kind: "experience", blocks: [{ id: "b", text }] }],
  claims: [],
});

describe("missingSelectionEntryFindings", () => {
  it("raises one blocking finding per must-include entry the draft leaves out", () => {
    const findings = missingSelectionEntryFindings(
      [
        entry("a", "Designed the payment ledger service"),
        entry("b", "Mentored four junior engineers"),
      ],
      draft("Designed the payment ledger service for settlements."),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ code: missingSelectionEntryCode, severity: "error" });
    expect(findings[0]?.message).toContain("Mentored four junior engineers");
  });

  it("raises nothing without must-include entries", () => {
    expect(missingSelectionEntryFindings([], draft("Anything"))).toEqual([]);
  });
});
