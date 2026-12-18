import { describe, expect, it } from "vitest";

import { projectHeadingOf } from "./cv-selection-project-host.js";

// Fictional project facts only.
const provenance = [
  { sourceId: "source-1", versionId: "version-1", kind: "candidate-provided", quote: "Atlas" },
];
const fact = (field: string, value: string, subjectId = "atlas", sources = provenance) => ({
  id: `fact-${field}`,
  subjectId,
  category: "project",
  field,
  value,
  provenance: sources,
});

describe("projectHeadingOf", () => {
  it("names a project by its cited name fact", () => {
    expect(
      projectHeadingOf("atlas", [fact("description", "A map tool"), fact("name", "Atlas")]),
    ).toEqual({
      text: "Atlas",
      evidence: [
        {
          sourcePath: "career-profile/source/source-1",
          locator: "version:version-1",
          excerpt: "Atlas",
        },
      ],
    });
  });

  it("gives no name for another subject, a long value or an uncited fact", () => {
    expect(projectHeadingOf("other", [fact("name", "Atlas")])).toBeUndefined();
    expect(projectHeadingOf("atlas", [fact("name", "A".repeat(81))])).toBeUndefined();
    expect(
      projectHeadingOf("atlas", [
        fact("name", "Atlas", "atlas", [{ ...provenance[0], kind: "inferred" } as never]),
      ]),
    ).toBeUndefined();
  });
});
