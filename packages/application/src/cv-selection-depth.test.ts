import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { describe, expect, it } from "vitest";

import {
  keepProjectDepth,
  namesPositionOnly,
  positionOnlyReason,
  projectDepthReason,
  withoutPositionsOnly,
} from "./cv-selection-depth.js";
import { type SelectionCandidate, sameAccomplishment } from "./cv-selection-distinct.js";
import { buildRoleFrame } from "./role-frame.js";

// Fictional accomplishments, projects and employers only.
function entry(
  id: string,
  action: string,
  over: { subjectId?: string; strength?: AccomplishmentLedgerEntry["strength"] } = {},
): AccomplishmentLedgerEntry {
  const readsFrom = { entryIds: [], factIds: ["f"] };
  return {
    id,
    subjectId: over.subjectId ?? "atlas",
    roleFactIds: ["f"],
    action: { basis: "inferred", value: action, readsFrom },
    part: { basis: "inferred", value: "owned", readsFrom },
    scale: null,
    outcome: null,
    consequence: null,
    skills: [],
    strength: over.strength ?? "activity-only",
  };
}

const candidate = (
  source: AccomplishmentLedgerEntry,
  over: Partial<SelectionCandidate> = {},
): SelectionCandidate => ({
  entry: source,
  answers: [],
  score: 0,
  tier: "cut",
  reason: "Answers no requirement of this job.",
  ...over,
});

const keptIds = (items: readonly SelectionCandidate[]) =>
  items.filter(({ tier }) => tier !== "cut").map((item) => item.entry.id);

/** A project of `count` distinct entries whose first one is kept for the job. */
const project = (subjectId: string, count: number, score = 4) => [
  candidate(entry(`${subjectId}-lead`, `Designed ${subjectId} planner`, { subjectId }), {
    tier: "must-include",
    score,
  }),
  ...Array.from({ length: count - 1 }, (_, at) =>
    candidate(
      entry(`${subjectId}-${at}`, `Wrote ${subjectId}${at} module${at} section${at}`, {
        subjectId,
      }),
    ),
  ),
];

describe("the depth of the main projects (#4056)", () => {
  it("shows one in five entries of a project that fits the job, the strongest first", () => {
    const items = project("atlas", 20);
    const strong = items[15] as SelectionCandidate;
    items[15] = { ...strong, entry: { ...strong.entry, strength: "measured-outcome" } };
    const answered = items[17] as SelectionCandidate;
    items[17] = { ...answered, answers: [{ requirementId: "r1", support: "partly-supports" }] };
    keepProjectDepth(items, new Set());
    expect(keptIds(items)).toEqual(["atlas-lead", "atlas-0", "atlas-14", "atlas-16"]);
    expect(items[17]?.reason).toBe(projectDepthReason);
  });

  it("stops at ten entries, and adds none to a project that shows enough", () => {
    const large = project("atlas", 90);
    keepProjectDepth(large, new Set());
    expect(keptIds(large)).toHaveLength(10);
    const small = project("atlas", 6);
    (small[1] as SelectionCandidate).tier = "should-include";
    keepProjectDepth(small, new Set());
    expect(keptIds(small)).toHaveLength(2);
  });

  it("covers the two best projects only, never a role or a project the job does not need", () => {
    const items = [
      ...project("atlas", 20, 9),
      ...project("beacon", 20, 6),
      ...project("cinder", 20, 3),
      ...project("role", 20, 12),
      ...project("dormant", 20).map((item) => ({ ...item, tier: "cut" as const })),
    ];
    keepProjectDepth(items, new Set(["role"]));
    const count = (id: string) => keptIds(items).filter((kept) => kept.startsWith(id)).length;
    expect(["atlas", "beacon", "cinder", "role", "dormant"].map(count)).toEqual([4, 4, 1, 1, 0]);
  });

  it("never adds a list of tools or another wording of a kept entry", () => {
    const items = [
      ...project("atlas", 5),
      candidate(entry("tools", "Used the stack, Kafka, Redis, Helm, Vault, Consul")),
      candidate(entry("again", "Designed the atlas planner", { strength: "stated-outcome" })),
    ];
    keepProjectDepth(items, new Set());
    expect(keptIds(items)).toEqual(["atlas-lead", "atlas-0"]);
  });
});

describe("entries that only name a job held (#4056)", () => {
  const roles = buildRoleFrame([
    { id: "r1", subjectId: "s1", category: "role", value: "Platform Engineer, Northwind Bank" },
    { id: "d1", subjectId: "s1", category: "date", value: "2015 - 2018" },
  ]).roles;

  it.each([
    "Platform Engineer role held for the title",
    "Worked at Northwind Bank in the 2015 to 2018 period as part of an assignment.",
    "Occupé le poste de Platform Engineer, Northwind Bank",
  ])("takes no place: %s", (action) => {
    const item = candidate(entry("held", action), { tier: "should-include" });
    expect(withoutPositionsOnly([item], roles)).toEqual([]);
    expect(item).toMatchObject({ tier: "cut", reason: positionOnlyReason });
  });

  it("keeps an entry that says what was done, or with an outcome", () => {
    expect(
      namesPositionOnly(entry("a", "Worked with auditors to close payment findings"), roles),
    ).toBe(false);
    expect(namesPositionOnly(entry("b", "Rebuilt Northwind Bank platform"), roles)).toBe(false);
    expect(
      namesPositionOnly(
        entry("c", "Worked at Northwind Bank", { strength: "stated-outcome" }),
        roles,
      ),
    ).toBe(false);
  });
});

describe("two long wordings of one accomplishment (#4056)", () => {
  const first = entry(
    "a",
    "Led the HARBOUR migration to central directory entitlement for the freight pricing application, chairing weekly meetings between several parties",
  );
  it("counts as one when they share eight words and half of the shorter one", () => {
    const second = entry(
      "b",
      "Centralised authentication and entitlement on sensitive systems through a central company directory (HARBOUR), led the migration of freight pricing application",
    );
    expect(sameAccomplishment(first, second)).toBe(true);
  });
  it("stays two when less is shared", () => {
    const other = entry(
      "c",
      "Tuned the freight pricing application so that nightly quotes finish early, with central monitoring and alerts for operators",
    );
    expect(sameAccomplishment(first, other)).toBe(false);
  });
});
