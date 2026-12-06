import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { describe, expect, it } from "vitest";

import { chooseCvSelection } from "./cv-selection-tiers.js";
import { buildRoleFrame } from "./role-frame.js";

// Fictional accomplishments, roles and requirements only.
const inferred = <Value extends string>(value: Value) => ({
  basis: "inferred" as const,
  value,
  readsFrom: { entryIds: [] as string[], factIds: ["f"] },
});

function entry(
  id: string,
  subjectId: string,
  strength: AccomplishmentLedgerEntry["strength"],
): AccomplishmentLedgerEntry {
  return {
    id,
    subjectId,
    roleFactIds: ["f"],
    action: inferred(`Did ${id}`),
    part: inferred("led" as const),
    scale: null,
    outcome: null,
    consequence: null,
    skills: [],
    strength,
  };
}

const roleFrame = buildRoleFrame([
  { id: "r1", subjectId: "s1", category: "role", value: "Lead engineer" },
  { id: "d1", subjectId: "s1", category: "date", value: "2021 - present" },
]);

const entries = [
  entry("critical", "s1", "stated-outcome"),
  entry("measured-low", "s1", "measured-outcome"),
  entry("partly-high", "s1", "activity-only"),
  entry("measured-unasked", "s1", "measured-outcome"),
  entry("nothing", "s1", "activity-only"),
  entry("project", "p1", "measured-outcome"),
];

const requirements = [
  { id: "r-crit", priority: "critical" as const },
  { id: "r-low", priority: "low" as const },
  { id: "r-high", priority: "high" as const },
  { id: "r-none", priority: "medium" as const },
];

const graded = {
  grading: { status: "graded" as const, instructionsVersion: "v", gradedPairs: 4 },
  entries: [
    {
      requirementId: "r-crit",
      candidates: [
        { chunkId: "critical", origin: "semantic" as const, grade: "supports" as const },
      ],
    },
    {
      requirementId: "r-low",
      candidates: [
        { chunkId: "measured-low", origin: "semantic" as const, grade: "supports" as const },
        { chunkId: "nothing", origin: "keyword" as const, grade: "does-not-support" as const },
      ],
    },
    {
      requirementId: "r-high",
      candidates: [
        { chunkId: "partly-high", origin: "both" as const, grade: "partly-supports" as const },
      ],
    },
    { requirementId: "r-none", candidates: [] },
  ],
};

const request = {
  ledger: { id: "ledger-1", version: 2, entries },
  usableEntryIds: entries.map(({ id }) => id),
  requirements,
  graded,
  roleFrame,
  createdAt: "2026-12-06T20:00:00.000Z",
};

describe("choosing what the CV must keep", () => {
  it("tiers each entry by the requirement it answers and its proof", () => {
    const selection = chooseCvSelection(request);
    const tier = (id: string) => selection.items.find((item) => item.entryId === id)?.tier;

    expect(tier("critical")).toBe("must-include");
    expect(tier("measured-low")).toBe("must-include");
    expect(tier("partly-high")).toBe("should-include");
    expect(tier("measured-unasked")).toBe("should-include");
    expect(tier("nothing")).toBe("cut");
    expect(tier("project")).toBe("cut");
    expect(selection.items.every((item) => item.reason.length > 0)).toBe(true);
    expect(selection.unansweredRequirementIds).toEqual(["r-none"]);
    expect(selection.roles).toEqual([
      { subjectId: "s1", role: "Lead engineer", dates: "2021 - present", undated: false },
    ]);
  });

  it("leaves out entries the CV may not use and falls back to retrieval when grading failed", () => {
    const selection = chooseCvSelection({
      ...request,
      usableEntryIds: ["critical", "partly-high"],
      graded: { ...graded, grading: { ...graded.grading, status: "failed" as const } },
    });
    expect(selection.items.map(({ entryId }) => entryId)).toEqual(["critical", "partly-high"]);
    expect(selection.items[0]).toMatchObject({ tier: "should-include" });
    expect(selection.items[0]?.reason).toContain("grading was unavailable");
  });
});
