import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";
import { isAppWrittenBlock, withoutAppWrittenBlocks } from "./author-revision-base.js";

const claim = (blockId: string, sectionId: string) => ({
  id: `claim-${blockId}`,
  text: blockId,
  sectionId,
  blockId,
  substantive: true,
  status: "unverified" as const,
  evidence: [],
});

const draft = {
  sections: [
    {
      id: "experience",
      blocks: [
        { id: "own-1", type: "bullet", text: "Text", claimIds: ["claim-own-1"] },
        {
          id: "role-added-acme",
          type: "paragraph",
          text: "Text",
          claimIds: ["claim-role-added-acme"],
        },
        {
          id: "selection-added-entry-1",
          type: "bullet",
          text: "Text",
          claimIds: ["claim-selection-added-entry-1"],
        },
      ],
    },
    {
      id: "section-added-skills",
      blocks: [{ id: "section-added-skills-1", type: "bullet", text: "Text", claimIds: [] }],
    },
  ],
  claims: [
    claim("own-1", "experience"),
    claim("role-added-acme", "experience"),
    claim("selection-added-entry-1", "experience"),
    claim("section-added-skills-1", "section-added-skills"),
  ],
} as unknown as DraftArtifact;

describe("withoutAppWrittenBlocks", () => {
  it("keeps only the writer's own blocks and claims, and drops a section the app wrote", () => {
    const base = withoutAppWrittenBlocks(draft);
    expect(base.sections.map(({ id }) => id)).toEqual(["experience"]);
    expect(base.sections[0]?.blocks.map(({ id }) => id)).toEqual(["own-1"]);
    expect(base.claims.map(({ id }) => id)).toEqual(["claim-own-1"]);
  });

  it("returns a draft without app lines unchanged", () => {
    const own = withoutAppWrittenBlocks(draft);
    expect(withoutAppWrittenBlocks(own)).toBe(own);
  });

  it("names the app's line prefixes", () => {
    expect(isAppWrittenBlock("selection-added-x")).toBe(true);
    expect(isAppWrittenBlock("candidate-added-x")).toBe(false);
  });
});
