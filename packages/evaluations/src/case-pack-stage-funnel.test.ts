import { describe, expect, it } from "vitest";

import { casePackFunnel, type FunnelExpectation } from "./case-pack-stage-funnel.js";

// A frozen synthetic case: fictional roles and accomplishment ids only (#3778).
const expectations: readonly FunnelExpectation[] = [
  { id: "acc-extract", roleId: "role-a" },
  { id: "acc-select", roleId: "role-a" },
  { id: "acc-revise", roleId: "role-b", pinned: true },
  { id: "acc-kept", roleId: "role-b", substitutes: ["acc-kept-alt"] },
  { id: "acc-excluded", roleId: "role-a", excluded: true },
];

const stages = {
  // The extraction loss: acc-extract never appears.
  extracted: ["acc-select", "acc-revise", "acc-kept", "acc-kept", "acc-excluded"],
  retrieved: ["acc-select", "acc-revise", "acc-kept-alt"],
  graded: ["acc-select", "acc-revise", "acc-kept"],
  // The selection loss: acc-select is not selected.
  selected: ["acc-revise", "acc-kept", "acc-kept-alt"],
  written: [
    { id: "acc-revise", roleId: "role-b" },
    { id: "acc-kept", roleId: "role-b" },
    // Duplicate mentions and an equivalent substitute count once.
    { id: "acc-kept-alt", roleId: "role-b" },
  ],
  // The revision loss: acc-revise is dropped.
  retained: [{ id: "acc-kept", roleId: "role-b" }],
} as const;

describe("case pack stage funnel (#3778)", () => {
  it("counts unique expected accomplishments per stage and marks unsaved stages unknown", () => {
    const funnel = casePackFunnel({ expectations, stages });
    expect(funnel.expected).toBe(4);
    expect(funnel.stages).toEqual([
      { stage: "extracted", status: "known", count: 3 },
      { stage: "retrieved", status: "known", count: 3 },
      { stage: "graded", status: "known", count: 3 },
      { stage: "selected", status: "known", count: 2 },
      { stage: "written", status: "known", count: 2 },
      { stage: "retained", status: "known", count: 1 },
      { stage: "exported", status: "unknown" },
    ]);
  });

  it("names the first loss of each seeded accomplishment", () => {
    const funnel = casePackFunnel({ expectations, stages });
    expect(funnel.firstLoss).toEqual([
      { id: "acc-extract", stage: "extracted" },
      { id: "acc-revise", stage: "retained" },
      { id: "acc-select", stage: "selected" },
    ]);
    expect(funnel.neverCarried).toEqual(["acc-extract"]);
    expect(funnel.lostPins).toEqual(["acc-revise"]);
  });

  it("gives a wrong-role claim no credit and keeps excluded details outside the denominator", () => {
    const funnel = casePackFunnel({
      expectations,
      stages: {
        ...stages,
        written: [
          { id: "acc-revise", roleId: "role-a" },
          { id: "acc-kept", roleId: "role-b" },
          { id: "acc-excluded", roleId: "role-a" },
        ],
      },
    });
    expect(funnel.stages.find(({ stage }) => stage === "written")).toEqual({
      stage: "written",
      status: "known",
      count: 1,
    });
    expect(funnel.firstLoss).toContainEqual({ id: "acc-revise", stage: "written" });
    expect(JSON.stringify(funnel)).not.toContain("acc-excluded");
  });

  it("reports every stage unknown when nothing was saved, and outputs ids only", () => {
    const funnel = casePackFunnel({ expectations, stages: {} });
    expect(funnel.stages.every(({ status }) => status === "unknown")).toBe(true);
    expect(funnel.firstLoss).toEqual([]);
    expect(Object.keys(funnel)).toEqual([
      "expected",
      "stages",
      "firstLoss",
      "neverCarried",
      "lostPins",
    ]);
  });
});
