import type { RunSnapshot } from "@draft-loop/orchestrator";
import { describe, expect, it } from "vitest";

import { draftVersionChanges, draftVersionMarkdown, draftVersions } from "./draft-versions.js";

function artifact(version: number, blocks: readonly [string, string][]) {
  return {
    id: `artifact-${version}`,
    version,
    createdAt: "2026-12-04T00:00:00.000Z",
    sections: [
      {
        id: "s1",
        title: "Experience",
        blocks: blocks.map(([id, text]) => ({ id, type: "bullet", text, claimIds: [] })),
      },
    ],
    claims: [],
    decisions: [],
  };
}

const history = [
  {
    step: "author",
    output: artifact(1, [
      ["b1", "Built a fictional tool."],
      ["b2", "Old line."],
    ]),
  },
  { step: "critic", output: { findings: [] } },
  {
    step: "revision",
    output: artifact(2, [
      ["b1", "Built a fictional tool in TypeScript."],
      ["b3", "New line."],
    ]),
  },
] as unknown as RunSnapshot["executionHistory"];

describe("draft versions", () => {
  it("lists every version the writer produced, oldest first", () => {
    const versions = draftVersions({ executionHistory: history });
    expect(versions.map(({ version }) => version)).toEqual([1, 2]);
    const markdown = draftVersionMarkdown(versions[0] as (typeof versions)[number], "run-1");
    expect(markdown).toContain("> Draft v1 of run run-1, not approved.");
    expect(markdown).toContain("## Experience");
    expect(markdown).toContain("- Built a fictional tool.");
  });

  it("shows what changed, arrived and left between two versions", () => {
    const [first, second] = draftVersions({ executionHistory: history });
    const changes = draftVersionChanges(first as never, second as never);
    expect(changes).toBe(
      [
        "--- v1",
        "+++ v2",
        "@@ Experience",
        "- Built a fictional tool.",
        "+ Built a fictional tool in TypeScript.",
        "+ New line.",
        "@@ Experience",
        "- Old line.",
        "",
      ].join("\n"),
    );
  });
});
