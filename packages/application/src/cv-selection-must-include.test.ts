import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { describe, expect, it } from "vitest";

import type { SelectionCandidate } from "./cv-selection-distinct.js";
import {
  beyondMustIncludeReason,
  limitMustInclude,
  maximumMustInclude,
} from "./cv-selection-must-include.js";

const candidate = (id: string, requirementId: string, score: number): SelectionCandidate => ({
  entry: {
    id,
    strength: "activity-only",
    part: { value: "led" },
  } as unknown as AccomplishmentLedgerEntry,
  answers: [{ requirementId, support: "supports" }],
  score,
  tier: "must-include",
  reason: "Supports a critical or high requirement.",
});
const priorities = new Map([
  ["r-crit", "critical" as const],
  ["r-high", "high" as const],
]);

describe("how many entries a CV must keep (#4102)", () => {
  it("keeps the strongest, with the best entry of every important requirement", () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      candidate(`c${index}`, "r-crit", 40 - index),
    );
    const rare = candidate("rare", "r-high", 1);
    limitMustInclude([...many, rare], priorities);
    const must = [...many, rare].filter(({ tier }) => tier === "must-include");
    expect(must).toHaveLength(maximumMustInclude);
    expect(rare.tier).toBe("must-include");
    expect(many[12]?.tier).toBe("must-include");
    expect(many[13]).toMatchObject({ tier: "should-include", reason: beyondMustIncludeReason });
  });

  it("changes nothing while the tier is short", () => {
    const few = Array.from({ length: maximumMustInclude }, (_, i) =>
      candidate(`c${i}`, "r-crit", 1),
    );
    limitMustInclude(few, priorities);
    expect(few.every(({ tier }) => tier === "must-include")).toBe(true);
  });
});
