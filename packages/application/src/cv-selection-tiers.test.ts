import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { describe, expect, it } from "vitest";

import {
  type ChooseCvSelectionRequest,
  chooseCvSelection,
  cvSelectionCompanionReason,
  cvSelectionShortlistSize,
} from "./cv-selection-tiers.js";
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
    // One partly match alone is kept only because the shortlist has room left.
    expect(tier("partly-high")).toBe("should-include");
    expect(selection.items.find((item) => item.entryId === "partly-high")?.reason).toContain(
      "room was left",
    );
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

  const partly = (chunkId: string) => ({
    chunkId,
    origin: "semantic" as const,
    grade: "partly-supports" as const,
  });
  const many = (count: number, subjectId = "s1") =>
    Array.from({ length: count }, (_, index) => entry(`e${index}`, subjectId, "activity-only"));
  const choose = (
    ledgerEntries: AccomplishmentLedgerEntry[],
    mapEntries: ChooseCvSelectionRequest["graded"]["entries"],
  ) =>
    chooseCvSelection({
      ...request,
      ledger: { id: "ledger-1", version: 2, entries: ledgerEntries },
      usableEntryIds: ledgerEntries.map(({ id }) => id),
      graded: { ...graded, entries: mapEntries },
    });

  it("keeps the number of a major project that no requirement asks for (#4032)", () => {
    const unasked = [...many(5, "p1"), entry("number", "p1", "measured-outcome")];
    const selection = choose(unasked, []);
    expect(selection.items[0]).toMatchObject({
      entryId: "number",
      tier: "should-include",
      answers: [],
    });
    expect(selection.items.filter(({ tier }) => tier !== "cut")).toHaveLength(1);
  });

  it("keeps an entry that partly supports two requirements, strongest first", () => {
    const selection = choose(many(3), [
      { requirementId: "r-crit", candidates: [partly("e1"), partly("e2")] },
      { requirementId: "r-high", candidates: [partly("e1"), partly("e0")] },
      { requirementId: "r-low", candidates: [partly("e2")] },
    ]);
    expect(selection.items.map(({ entryId, tier }) => [entryId, tier])).toEqual([
      ["e1", "should-include"],
      ["e2", "should-include"],
      ["e0", "should-include"],
    ]);
  });

  it("keeps specific a requirement a minority of the entries read against it partly support (#4016)", () => {
    const unsupported = (chunkId: string) => ({
      ...partly(chunkId),
      grade: "does-not-support" as const,
    });
    const ids = Array.from({ length: 60 }, (_, index) => `e${index}`);
    const selection = choose(many(60), [
      {
        requirementId: "r-crit",
        candidates: [...ids.slice(0, 10).map(partly), ...ids.slice(10).map(unsupported)],
      },
      { requirementId: "r-high", candidates: [partly("e0")] },
    ]);
    const e0 = selection.items.find(({ entryId }) => entryId === "e0");
    expect(e0?.tier).toBe("should-include");
    expect(e0?.reason).toBe("Partly supports 2 requirements.");
  });

  it("does not keep entries for partly supporting a requirement many entries partly support", () => {
    const ledgerEntries = [...many(20), entry("other-role", "s2", "activity-only")];
    const twoRoles = buildRoleFrame([
      { id: "r1", subjectId: "s1", category: "role", value: "Lead engineer" },
      { id: "d1", subjectId: "s1", category: "date", value: "2021 - present" },
      { id: "r2", subjectId: "s2", category: "role", value: "Engineer" },
      { id: "d2", subjectId: "s2", category: "date", value: "2015 - 2020" },
    ]);
    const selection = chooseCvSelection({
      ...request,
      roleFrame: twoRoles,
      ledger: { id: "ledger-1", version: 2, entries: ledgerEntries },
      usableEntryIds: ledgerEntries.map(({ id }) => id),
      graded: {
        ...graded,
        entries: [
          { requirementId: "r-crit", candidates: ledgerEntries.map(({ id }) => partly(id)) },
          {
            requirementId: "r-high",
            candidates: [{ ...partly("e3"), grade: "supports" as const }],
          },
        ],
      },
    });
    const keptIds = selection.items
      .filter(({ tier }) => tier !== "cut")
      .map((item) => item.entryId);
    // The one real match, then the places each dated job has (#4080).
    expect(keptIds).toHaveLength(5);
    expect(keptIds[0]).toBe("e3");
    expect(keptIds).toContain("other-role");
    expect(selection.items.find(({ entryId }) => entryId === "e1")?.reason).toContain(
      "many entries",
    );
  });

  it("trims kept entries to the size a two-page CV has room for", () => {
    const ledgerEntries = [
      ...many(cvSelectionShortlistSize + 5),
      entry("spare", "s1", "activity-only"),
    ];
    const selection = choose(ledgerEntries, [
      {
        requirementId: "r-low",
        candidates: ledgerEntries
          .filter(({ id }) => id !== "spare")
          .map(({ id }) => ({ ...partly(id), grade: "supports" as const })),
      },
      { requirementId: "r-crit", candidates: [partly("e33")] },
      { requirementId: "r-high", candidates: [partly("spare")] },
    ]);
    // A single partly match gets no place when the shortlist is full.
    expect(selection.items.find(({ entryId }) => entryId === "spare")?.tier).toBe("cut");
    const keptIds = selection.items
      .filter(({ tier }) => tier !== "cut")
      .map((item) => item.entryId);
    // Two entries without room stay beside a kept entry of their role (#4017); the rest are cut.
    const companions = selection.items.filter(
      ({ reason }) => reason === cvSelectionCompanionReason,
    );
    expect(companions).toHaveLength(2);
    expect(keptIds).toHaveLength(cvSelectionShortlistSize + 2);
    expect(keptIds[0]).toBe("e33");
    expect(selection.items.filter(({ reason }) => reason.includes("two-page CV"))).toHaveLength(3);
  });

  it("keeps the entry that meets a specific need when most entries meet the common ones (#4105)", () => {
    const common = many(cvSelectionShortlistSize + 10);
    const supported = common.map(({ id }) => ({ ...partly(id), grade: "supports" as const }));
    const selection = choose(
      [...common, entry("specific", "s1", "activity-only")],
      [
        { requirementId: "r-crit", candidates: supported },
        { requirementId: "r-high", candidates: supported },
        {
          requirementId: "r-none",
          candidates: [{ ...partly("specific"), grade: "supports" as const }],
        },
      ],
    );
    expect(selection.items.find(({ entryId }) => entryId === "specific")?.tier).toBe(
      "should-include",
    );
    expect(selection.unansweredRequirementIds).toEqual(["r-low"]);
  });
});
