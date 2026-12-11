import { describe, expect, it } from "vitest";

import type { OmissionCheckOmission } from "./critic-omission-check.js";
import { criticRanksOmissions, rankOmissionChecks } from "./critic-omission-ranking.js";

const omission = (chunkId: string, themeId = "theme-1"): OmissionCheckOmission => ({
  chunkId,
  themeId,
  accomplishment: `Accomplishment of ${chunkId}`,
  role: "Engineer",
  status: "left-out",
  move: "Add it.",
});

const themes = [
  { id: "theme-1", title: "Tooling", requirementIds: ["r-high"] },
  { id: "theme-2", title: "Reliability", requirementIds: ["r-low", "r-critical"] },
  { id: "theme-3", title: "Writing", requirementIds: [] },
];
const requirements = [
  { id: "r-high", priority: "high" },
  { id: "r-critical", priority: "critical" },
  { id: "r-low", priority: "low" },
];
const chunk = (id: string, themeIds: string[] = []) => ({ id, themeIds, text: id });
const ranked = (
  slices: Parameters<typeof rankOmissionChecks>[0],
  checked: Parameters<typeof rankOmissionChecks>[1],
) => rankOmissionChecks(slices, checked, requirements).map(({ chunkId }) => chunkId);

describe("rankOmissionChecks", () => {
  it("puts answers from a chunk a theme cites before the others, whatever their slice", () => {
    const slices = [
      { themes, chunks: [chunk("a"), chunk("b")] },
      { themes, chunks: [chunk("c", ["theme-1"]), chunk("d")] },
    ];
    expect(
      ranked(slices, [
        [omission("a"), omission("b")],
        [omission("d"), omission("c")],
      ]),
    ).toEqual(["c", "a", "d", "b"]);
  });

  it("orders by the best priority among the theme's requirements, a theme with none last", () => {
    const slices = [{ themes, chunks: [chunk("a"), chunk("b"), chunk("c")] }];
    expect(
      ranked(slices, [
        [omission("a", "theme-3"), omission("b", "theme-1"), omission("c", "theme-2")],
      ]),
    ).toEqual(["c", "b", "a"]);
  });

  it("takes every slice's first answer before any slice's second, then slice order", () => {
    const slices = [
      { themes, chunks: [chunk("a"), chunk("b")] },
      { themes, chunks: [chunk("c"), chunk("d")] },
    ];
    expect(
      ranked(slices, [
        [omission("a"), omission("b")],
        [omission("c"), omission("d")],
      ]),
    ).toEqual(["a", "c", "b", "d"]);
  });

  it("keeps the slices' order when it knows no priority, and returns nothing for no answer", () => {
    const slices = [{ themes, chunks: [chunk("a"), chunk("b")] }];
    expect(
      rankOmissionChecks(slices, [[omission("a", "theme-2"), omission("b")]]).map(
        ({ chunkId }) => chunkId,
      ),
    ).toEqual(["a", "b"]);
    expect(rankOmissionChecks([], [])).toEqual([]);
  });

  it("applies to the critic version that blocks on three", () => {
    expect(criticRanksOmissions("cli-critic-v13")).toBe(true);
    expect(criticRanksOmissions("cli-critic-v12")).toBe(false);
  });
});
