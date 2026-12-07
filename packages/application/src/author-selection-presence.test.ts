import { describe, expect, it } from "vitest";

import {
  missingSelectionEntryCode,
  missingSelectionEntryFindings,
  thinSelectionDraftFindings,
  withOneThinDraft,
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

describe("thinSelectionDraftFindings (#3573)", () => {
  const kept = [
    "Designed the payment ledger service",
    "Mentored four junior engineers",
    "Migrated the reporting warehouse",
    "Automated release pipelines nightly",
    "Negotiated vendor hosting contracts",
    "Published quarterly reliability reviews",
  ].map((value, index) => entry(`e${index}`, value));

  it("raises thin-draft when the draft carries under half of the kept entries", () => {
    const findings = thinSelectionDraftFindings(
      kept,
      draft("Designed the payment ledger service."),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ code: "thin-draft", severity: "error" });
    expect(findings[0]?.message).toContain("1 of the 6");
  });

  it("stays quiet for a small selection or a draft carrying half", () => {
    expect(thinSelectionDraftFindings(kept.slice(0, 3), draft("Nothing"))).toEqual([]);
    const half = draft(
      kept
        .slice(0, 3)
        .map(({ action }) => (action as { value: string }).value)
        .join(". "),
    );
    expect(thinSelectionDraftFindings(kept, half)).toEqual([]);
  });

  it("keeps one thin-draft finding", () => {
    const thin = {
      code: "thin-draft",
      category: "coverage",
      severity: "error",
      message: "m",
    } as const;
    expect(withOneThinDraft([thin, { ...thin, message: "n" }])).toEqual([thin]);
  });
});
