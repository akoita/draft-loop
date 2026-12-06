import { describe, expect, it } from "vitest";

import { type CvSelection, cvSelectionSchema, cvSelectionUnknownIds } from "./cv-selection.js";

// Fictional roles and requirements only.
const selection: CvSelection = {
  schemaVersion: 1,
  createdAt: "2026-12-06T20:00:00.000Z",
  ledger: { id: "ledger-1", version: 3 },
  roles: [
    {
      subjectId: "s1",
      role: "Lead engineer",
      employer: "Northwind",
      dates: "2021 – present",
      undated: false,
    },
    { subjectId: "s2", role: "Engineer", undated: true },
  ],
  items: [
    {
      entryId: "a1",
      subjectId: "s1",
      tier: "must-include",
      answers: [{ requirementId: "r1", support: "supports" }],
      reason: "Answers the critical requirement with a measured outcome.",
    },
    {
      entryId: "a2",
      subjectId: "s2",
      tier: "cut",
      answers: [],
      reason: "Answers no requirement; the role keeps its line.",
    },
  ],
  unansweredRequirementIds: ["r2"],
};

describe("the CV selection record", () => {
  it("accepts a selection and finds names the run does not know", () => {
    expect(cvSelectionSchema.parse(selection)).toEqual(selection);
    expect(
      cvSelectionUnknownIds(selection, {
        entryIds: new Set(["a1", "a2"]),
        requirementIds: new Set(["r1", "r2"]),
      }),
    ).toEqual([]);
    expect(
      cvSelectionUnknownIds(selection, {
        entryIds: new Set(["a1"]),
        requirementIds: new Set(["r1"]),
      }),
    ).toEqual(["a2", "r2"]);
  });

  it("refuses duplicates and a kept entry that answers nothing outside the listed roles", () => {
    const duplicate = { ...selection, items: [selection.items[0], selection.items[0]] };
    expect(cvSelectionSchema.safeParse(duplicate).success).toBe(false);
    const stray = {
      ...selection,
      items: [{ ...selection.items[1], subjectId: "s9", tier: "should-include" }],
    };
    expect(cvSelectionSchema.safeParse(stray).success).toBe(false);
  });
});
