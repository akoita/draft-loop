import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { describe, expect, it } from "vitest";

import { authorCvSelection, ledgerOmissionEntries } from "./cv-selection-author-input.js";

// Fictional accomplishments and roles only.
const inferred = (value: string) => ({
  basis: "inferred" as const,
  value,
  readsFrom: { entryIds: [] as string[], factIds: ["f"] },
});

function entry(id: string, subjectId: string, action: string): AccomplishmentLedgerEntry {
  return {
    id,
    subjectId,
    roleFactIds: [],
    action: inferred(action),
    part: inferred("led") as never,
    scale: null,
    outcome: inferred("cut latency in half"),
    consequence: null,
    skills: [],
    strength: "activity-only",
  };
}

const entries = [
  entry("a", "now", "Built a search service"),
  entry("b", "now", "Ran the on-call rota"),
  entry("c", "old", "Wrote a billing export"),
  entry("d", "old", "Organised a meetup"),
];

const item = (entryId: string, subjectId: string, tier: string) =>
  ({ entryId, subjectId, tier, answers: [], reason: "r" }) as never;

describe("authorCvSelection", () => {
  it("groups kept entries by role in frame order, must-include first, cuts left out", () => {
    const view = authorCvSelection(
      {
        roles: [
          { subjectId: "now", role: "Lead engineer", employer: "Northwind" },
          { subjectId: "old", role: "Analyst" },
        ] as never,
        items: [
          item("b", "now", "should-include"),
          item("a", "now", "must-include"),
          item("c", "old", "should-include"),
          item("d", "old", "cut"),
        ],
      },
      entries,
    );
    expect(view).toEqual({
      roles: [
        {
          role: "Lead engineer, Northwind",
          entries: [
            { id: "a", tier: "must-include", text: "Built a search service. cut latency in half" },
            { id: "b", tier: "should-include", text: "Ran the on-call rota. cut latency in half" },
          ],
        },
        {
          role: "Analyst",
          entries: [
            {
              id: "c",
              tier: "should-include",
              text: "Wrote a billing export. cut latency in half",
            },
          ],
        },
      ],
    });
  });

  it("is undefined when nothing is kept", () => {
    expect(
      authorCvSelection({ roles: [], items: [item("d", "old", "cut")] }, entries),
    ).toBeUndefined();
  });
});

describe("ledgerOmissionEntries (#3834)", () => {
  it("marks the entries the selection cut and leaves the others unmarked", () => {
    const view = ledgerOmissionEntries(
      {
        roles: [{ subjectId: "now", role: "Lead engineer", employer: "Northwind" }] as never,
        items: [item("a", "now", "must-include"), item("b", "now", "cut")],
      },
      entries.slice(0, 3),
    );
    expect(view.map(({ id, cut }) => [id, cut])).toEqual([
      ["a", undefined],
      ["b", true],
      ["c", undefined],
    ]);
  });
});
