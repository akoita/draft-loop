import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import {
  restoredRoleLine,
  restoreMissingRoles,
  roleRestoredFindings,
} from "./author-role-restore.js";
import { buildRoleFrame } from "./role-frame.js";

// Fictional roles and drafts only.
const provenance = [
  { sourceId: "source-1", versionId: "version-1", kind: "candidate-provided", quote: "A quote." },
];
const role = (subjectId: string, title: string, employer: string, dates: string, sourced = true) =>
  [
    ["role", title],
    ["employer", employer],
    ["date", dates],
  ].map(([category, value]) => ({
    id: `${subjectId}-${category}`,
    category,
    subjectId,
    value,
    ...(sourced ? { provenance } : {}),
  }));
const frame = buildRoleFrame([
  ...role("new", "Staff Engineer", "Example Ledger", "2022 to present"),
  ...role("mid", "Engineer", "Sample Freight", "2018 to 2022"),
  ...role("old", "Developer", "Demo Bank", "2012 to 2018"),
  ...role("first", "Intern", "Trial Works", "2011 to 2012", false),
] as never);

const block = (id: string, type: "paragraph" | "bullet", text: string) => ({
  id,
  type,
  text,
  claimIds: [],
});
const draft = (blocks: ReturnType<typeof block>[]) =>
  ({
    id: "artifact-1",
    sections: [{ id: "experience", kind: "experience", title: "Experience", blocks }],
    claims: [],
  }) as unknown as DraftArtifact;

describe("restoreMissingRoles (#3893)", () => {
  it("adds a left-out role line before the next older role, with a cited claim", () => {
    const { artifact, restored } = restoreMissingRoles(
      draft([
        block("r1", "paragraph", "Staff Engineer | Example Ledger | 2022 to present"),
        block("r1b1", "bullet", "Designed the ledger."),
        block("r3", "paragraph", "Developer, Demo Bank | 2012 to 2018"),
        block("r3b1", "bullet", "Built reports."),
        block("loose", "paragraph", "Skills: Go, SQL."),
      ]),
      frame,
    );
    expect(restored.map(({ subjectId }) => subjectId)).toEqual(["mid"]);
    expect(artifact.sections[0]?.blocks.map(({ id }) => id)).toEqual([
      "r1",
      "r1b1",
      "role-added-mid",
      "r3",
      "r3b1",
      "loose",
    ]);
    expect(artifact.sections[0]?.blocks[2]?.text).toBe("Engineer, Sample Freight | 2018 to 2022");
    expect(artifact.claims).toEqual([
      expect.objectContaining({
        id: "claim-role-added-mid",
        blockId: "role-added-mid",
        status: "unverified",
        substantive: true,
      }),
    ]);
    expect(artifact.claims[0]?.evidence[0]).toEqual({
      sourcePath: "career-profile/source/source-1",
      locator: "version:version-1",
      excerpt: "A quote.",
    });
  });

  it("keeps career order for several roles and puts the oldest after the last bullet", () => {
    const { artifact } = restoreMissingRoles(
      draft([
        block("r1", "paragraph", "Staff Engineer | Example Ledger | 2022 to present"),
        block("r1b1", "bullet", "Designed the ledger."),
        block("loose", "paragraph", "Skills: Go, SQL."),
      ]),
      frame,
    );
    expect(artifact.sections[0]?.blocks.map(({ id }) => id)).toEqual([
      "r1",
      "r1b1",
      "role-added-mid",
      "role-added-old",
      "loose",
    ]);
  });

  it("leaves a role with no source, a named role and a draft without Experience alone", () => {
    const full = draft([
      block("r1", "paragraph", "Example Ledger"),
      block("r2", "paragraph", "Sample Freight"),
      block("r3", "paragraph", "Demo Bank"),
    ]);
    const result = restoreMissingRoles(full, frame);
    expect(result.restored).toEqual([]);
    expect(result.artifact).toBe(full);
    const none = { id: "a", sections: [], claims: [] } as unknown as DraftArtifact;
    expect(restoreMissingRoles(none, frame).artifact).toBe(none);
  });

  it("leaves a narrated sentence out of the role line (#3981)", () => {
    const line = (title: string | undefined, employer: string | undefined) =>
      restoredRoleLine({ role: title, employer, dates: "2018 to 2022" } as never);
    expect(line("he held the lead role without the formal title", "Sample Freight")).toBe(
      "Sample Freight | 2018 to 2022",
    );
    expect(line("This is the period of the lead function.", "Sample Freight")).toBe(
      "Sample Freight | 2018 to 2022",
    );
    expect(line("Engineer", "Sample Freight")).toBe("Engineer, Sample Freight | 2018 to 2022");
    // With no employer the sentence is all that names the role, so it stays.
    expect(line("she led the team", undefined)).toBe("she led the team | 2018 to 2022");
  });

  it("says which role lines were restored, as one warning", () => {
    expect(roleRestoredFindings([])).toEqual([]);
    const [finding] = roleRestoredFindings([frame.roles[1] as never]);
    expect(finding).toMatchObject({ code: "experience-role-added", severity: "warning" });
    expect(finding?.message).toContain('"Engineer, Sample Freight | 2018 to 2022"');
  });
});
