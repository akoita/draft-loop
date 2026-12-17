import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { orderExperienceRoles, rolesReorderedFindings } from "./author-role-order.js";

// Fictional roles only.
const block = (id: string, type: "paragraph" | "bullet", text: string) => ({
  id,
  type,
  text,
  claimIds: [],
});
const draft = (blocks: ReturnType<typeof block>[]) =>
  ({
    id: "artifact-1",
    sections: [
      { id: "summary", kind: "summary", title: "Summary", order: 0, blocks: [] },
      { id: "experience", kind: "experience", title: "Experience", order: 1, blocks },
    ],
    claims: [],
  }) as unknown as DraftArtifact;

const ids = (artifact: DraftArtifact) => artifact.sections[1]?.blocks.map(({ id }) => id);

describe("orderExperienceRoles (#3918)", () => {
  it("moves each role with its lines so the newest comes first", () => {
    const start = draft([
      block("intro", "paragraph", "Platform engineer."),
      block("old", "paragraph", "Developer, Demo Bank | 2012 to 2018"),
      block("old-1", "bullet", "Built reports."),
      block("now", "paragraph", "Staff Engineer, Example Ledger | 2022 to present"),
      block("now-1", "bullet", "Designed the ledger."),
      block("mid", "paragraph", "Engineer, Sample Freight | 2018 to 2022"),
      block("mid-intro", "paragraph", "Freight routing."),
      block("mid-1", "bullet", "Automated releases."),
    ]);
    const { artifact, reordered } = orderExperienceRoles(start);
    expect(reordered).toBe(true);
    expect(ids(artifact)).toEqual([
      "intro",
      "now",
      "now-1",
      "mid",
      "mid-intro",
      "mid-1",
      "old",
      "old-1",
    ]);
    expect(rolesReorderedFindings(reordered)[0]).toMatchObject({ severity: "warning" });
  });

  it("leaves a draft in order, and a role whose end cannot be compared, where they are", () => {
    const ordered = draft([
      block("now", "paragraph", "Staff Engineer | 2022 to present"),
      block("free", "paragraph", "Freelance | Various"),
      block("old", "paragraph", "Developer | 2012 to 2018"),
    ]);
    expect(orderExperienceRoles(ordered)).toEqual({ artifact: ordered, reordered: false });
    expect(rolesReorderedFindings(false)).toEqual([]);
  });
});
