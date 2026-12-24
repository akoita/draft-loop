import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { majorProjectEntries } from "@draft-loop/schemas/cv-selection";
import { describe, expect, it } from "vitest";

import {
  cutDuplicates,
  demoteToolLists,
  duplicateEntryReason,
  jobsOf,
  keepProjectOutcomes,
  keepRoleFloor,
  listsToolsOnly,
  projectFloorReason,
  roleFloorReason,
  type SelectionCandidate,
  sameAccomplishment,
} from "./cv-selection-distinct.js";
import { buildRoleFrame } from "./role-frame.js";

// Fictional accomplishments, roles and employers only.
function entry(
  id: string,
  action: string,
  over: { subjectId?: string; strength?: AccomplishmentLedgerEntry["strength"] } = {},
): AccomplishmentLedgerEntry {
  const readsFrom = { entryIds: [], factIds: ["f"] };
  return {
    id,
    subjectId: over.subjectId ?? "s1",
    roleFactIds: ["f"],
    action: { basis: "inferred", value: action, readsFrom },
    part: { basis: "inferred", value: "led", readsFrom },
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

const answers = [{ requirementId: "r1", support: "partly-supports" as const }];
const keptIds = (items: readonly SelectionCandidate[]) =>
  items.filter(({ tier }) => tier !== "cut").map((item) => item.entry.id);

const toolList = "Worked with the platform stack, Kafka, Redis, Terraform, Docker Swarm, Helm";

describe("one place per accomplishment (#4020)", () => {
  it("recognises one accomplishment in two wordings and tells different ones apart", () => {
    const moved = entry("a", "Moved the warehouse sign-in to a central directory");
    expect(
      sameAccomplishment(
        moved,
        entry("b", "Led the move of warehouse sign-in to the central company directory"),
      ),
    ).toBe(true);
    expect(sameAccomplishment(moved, entry("c", "Cut the nightly billing run to an hour"))).toBe(
      false,
    );
    // Too few words to compare: only identical text is a duplicate.
    expect(sameAccomplishment(entry("d", "Did it"), entry("e", "Did that"))).toBe(false);
  });

  it("keeps the strongest wording, whatever subject it is filed under", () => {
    const items = [
      candidate(entry("weak", "Moved the warehouse sign-in to a central directory"), {
        tier: "should-include",
        score: 1,
      }),
      candidate(
        entry("strong", "Led the warehouse sign-in move to the central directory", {
          subjectId: "s2",
        }),
        { tier: "must-include", score: 4 },
      ),
    ];
    cutDuplicates(items);
    expect(keptIds(items)).toEqual(["strong"]);
    expect(items[0]?.reason).toBe(duplicateEntryReason);
  });
});

describe("lists of tools (#4020)", () => {
  it("never makes a list of tools must-include", () => {
    const tools = candidate(entry("tools", toolList), { tier: "must-include", score: 4 });
    const achievement = candidate(entry("built", "Built the billing service"), {
      tier: "must-include",
      score: 4,
    });
    demoteToolLists([tools, achievement]);
    expect(tools).toMatchObject({ tier: "should-include", score: 2 });
    expect(achievement).toMatchObject({ tier: "must-include", score: 4 });
  });

  it("leaves an entry with a stated outcome alone", () => {
    expect(listsToolsOnly(entry("a", toolList))).toBe(true);
    expect(listsToolsOnly(entry("b", toolList, { strength: "stated-outcome" }))).toBe(false);
  });
});

const roles = buildRoleFrame([
  { id: "r1", subjectId: "s1", category: "role", value: "Engineer, Northwind Bank" },
  { id: "d1", subjectId: "s1", category: "date", value: "2015 - 2018" },
  { id: "r2", subjectId: "s2", category: "role", value: "Consultant, Northwind Bank" },
  { id: "d2", subjectId: "s2", category: "date", value: "2015 - 2018" },
  { id: "r3", subjectId: "s3", category: "role", value: "Engineer, Harbour Freight" },
  { id: "d3", subjectId: "s3", category: "date", value: "2019 - 2021" },
]).roles;

describe("what each dated job shows at least (#4020)", () => {
  it("reads two subjects with the same years and employer as one job", () => {
    expect(jobsOf(roles).map((ids) => [...ids].sort())).toEqual(
      expect.arrayContaining([["s1", "s2"], ["s3"]]),
    );
    expect(jobsOf(roles)).toHaveLength(2);
  });

  it("adds a job's strongest entries, answered first, without duplicates or tool lists", () => {
    const items = [
      candidate(entry("tools", toolList, { subjectId: "s3" })),
      candidate(entry("plain", "Wrote the parcel label printer", { subjectId: "s3" })),
      candidate(
        entry("number", "Halved the parcel sorting time across depots", {
          subjectId: "s3",
          strength: "measured-outcome",
        }),
      ),
      candidate(entry("answered", "Reviewed the customs export format", { subjectId: "s3" }), {
        answers,
      }),
      candidate(
        entry("again", "Halved parcel sorting time across the depots", { subjectId: "s3" }),
      ),
    ];
    keepRoleFloor(items, roles);
    expect(keptIds(items)).toEqual(["number", "answered"]);
    expect(items[2]?.reason).toBe(roleFloorReason);
  });

  it("adds nothing to a job that already shows enough under either of its subjects", () => {
    const items = [
      candidate(entry("a", "Built the ledger export"), { tier: "must-include" }),
      candidate(entry("b", "Ran the payments cutover", { subjectId: "s2" }), {
        tier: "should-include",
      }),
      candidate(entry("c", "Drew the settlement diagrams", { subjectId: "s2" })),
    ];
    keepRoleFloor(items, roles);
    expect(keptIds(items)).toEqual(["a", "b"]);
  });
});

describe("the number of a major project (#4020)", () => {
  const project = (count: number) => [
    ...Array.from({ length: count - 1 }, (_, index) =>
      candidate(entry(`p${index}`, `Wrote part ${index}`, { subjectId: "project" })),
    ),
    candidate(
      entry("measured", "Moved forty services to the new cluster", {
        subjectId: "project",
        strength: "measured-outcome",
      }),
    ),
  ];
  const listed = new Set(["s1"]);

  it("keeps the best measured outcome of a project with many entries", () => {
    const items = project(majorProjectEntries);
    keepProjectOutcomes(items, listed);
    expect(keptIds(items)).toEqual(["measured"]);
    expect(items.at(-1)?.reason).toBe(projectFloorReason);
  });

  it("leaves a small project, and a listed role, to the other rules", () => {
    const small = project(majorProjectEntries - 1);
    keepProjectOutcomes(small, listed);
    expect(keptIds(small)).toEqual([]);
    const role = project(majorProjectEntries);
    keepProjectOutcomes(role, new Set(["project"]));
    expect(keptIds(role)).toEqual([]);
  });
});
