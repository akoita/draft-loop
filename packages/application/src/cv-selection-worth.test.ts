import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { describe, expect, it } from "vitest";

import type { SelectionCandidate } from "./cv-selection-distinct.js";
import {
  entriesPerJob,
  entryWorth,
  entryWorthReason,
  outweighedReason,
  shareByWorth,
} from "./cv-selection-worth.js";
import { buildRoleFrame } from "./role-frame.js";

// Fictional accomplishments, projects and employers only.
const readsFrom = { entryIds: [], factIds: ["f"] };
const names = [
  "ledger",
  "harbour",
  "turbine",
  "orchard",
  "compass",
  "granite",
  "lantern",
  "meadow",
];

function item(
  at: number,
  over: Partial<SelectionCandidate> & {
    strength?: AccomplishmentLedgerEntry["strength"];
    part?: AccomplishmentLedgerEntry["part"]["value"];
    subjectId?: string;
    action?: string;
  } = {},
): SelectionCandidate {
  const { strength, part, subjectId, action, ...rest } = over;
  const name = `${names[at % names.length]}${at}`;
  return {
    entry: {
      id: `e${at}`,
      subjectId: subjectId ?? "job",
      roleFactIds: ["f"],
      action: {
        basis: "inferred",
        value: action ?? `Rebuilt ${name} importer${at} schedule${at}`,
        readsFrom,
      },
      part: { basis: "inferred", value: part ?? "owned", readsFrom },
      scale: null,
      outcome: null,
      consequence: null,
      skills: [],
      strength: strength ?? "activity-only",
    },
    answers: [],
    score: 0,
    tier: "cut",
    reason: "Answers no requirement of this job.",
    ...rest,
  };
}

const partly = {
  tier: "should-include" as const,
  answers: [
    { requirementId: "r1", support: "partly-supports" as const },
    { requirementId: "r2", support: "partly-supports" as const },
  ],
};
const supports = {
  tier: "should-include" as const,
  answers: [{ requirementId: "r1", support: "supports" as const }],
};
const roles = buildRoleFrame([
  { id: "r", subjectId: "job", category: "role", value: "Engineer" },
  { id: "d", subjectId: "job", category: "date", value: "2015 - 2020" },
]).roles;
const listed = new Set(["job"]);
const kept = (items: readonly SelectionCandidate[]) =>
  items.filter(({ tier }) => tier !== "cut").map(({ entry }) => entry.id);

describe("sharing a job's places by worth", () => {
  it("counts the candidate's part, the outcome, the detail and the answers", () => {
    const plain = entryWorth(item(0, { part: "contributed" }));
    expect(entryWorth(item(0))).toBeGreaterThan(plain);
    expect(
      entryWorth(item(0, { part: "contributed", strength: "stated-outcome" })),
    ).toBeGreaterThan(plain);
    expect(entryWorth(item(0, { part: "contributed", ...partly }))).toBeGreaterThan(plain);
    expect(
      entryWorth(item(0, { part: "contributed", action: "Rebuilt the importer ".repeat(10) })),
    ).toBeGreaterThan(plain);
  });

  it("gives a partly match's place to stronger entries of the same job", () => {
    const items = [
      item(0, { ...partly, part: "contributed" }),
      ...[1, 2, 3, 4].map((at) => item(at, { strength: "measured-outcome" })),
      item(5),
    ];
    shareByWorth(items, roles, listed);
    expect(kept(items)).toEqual(["e1", "e2", "e3", "e4"]);
    expect(items[0]?.reason).toBe(outweighedReason);
    expect(items[1]?.reason).toBe(entryWorthReason);
  });

  it("does not give a place back to an entry that repeats one now shown (#4108)", () => {
    const action = "Added batch supervision screens, a web service trigger and a report mail";
    const items = [
      item(0, { ...partly, part: "contributed", action }),
      item(1, { strength: "measured-outcome", action: `${action} for operators` }),
    ];
    shareByWorth(items, roles, listed);
    expect(kept(items)).toEqual(["e1"]);
  });

  it("never takes the place of an entry that supports a requirement", () => {
    const items = [
      ...[0, 1, 2, 3, 4].map((at) => item(at, { ...supports, part: "contributed" })),
      item(5, { strength: "measured-outcome" }),
    ];
    shareByWorth(items, roles, listed);
    expect(kept(items)).toEqual(["e0", "e1", "e2", "e3", "e4"]);
  });

  it("keeps a weak entry when no other distinct one can take its place", () => {
    const items = [
      item(0, partly),
      item(1, { action: "Rebuilt ledger0 importer0 schedule0 again" }),
      item(2, { action: "Python, Java, Go, SQL, Rust, Kotlin" }),
    ];
    shareByWorth(items, roles, listed);
    expect(kept(items)).toHaveLength(1);
  });

  it("shows no more than a job's places, and nothing for an undated subject", () => {
    const items = Array.from({ length: 8 }, (_, at) => item(at));
    shareByWorth(items, roles, listed);
    expect(kept(items)).toHaveLength(entriesPerJob);
    const undated = Array.from({ length: 8 }, (_, at) => item(at));
    shareByWorth(undated, [], listed);
    expect(kept(undated)).toEqual([]);
  });

  it("deepens a major project only when one of its entries supports the job", () => {
    const project = (lead: Partial<SelectionCandidate>) => [
      item(0, { subjectId: "atlas", ...lead }),
      ...Array.from({ length: 14 }, (_, at) => item(at + 1, { subjectId: "atlas" })),
    ];
    const fits = project(supports);
    shareByWorth(fits, [], new Set());
    expect(kept(fits)).toHaveLength(3);
    const other = project(partly);
    shareByWorth(other, [], new Set());
    expect(kept(other)).toEqual(["e0"]);
  });
});
