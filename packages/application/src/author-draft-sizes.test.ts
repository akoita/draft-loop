import { describe, expect, it } from "vitest";

import { authorDraftSizes, proposalShape, proposalSizeCounts } from "./author-draft-sizes.js";

const proposal = {
  sections: [
    { id: "summary", blocks: [{}, {}] },
    { id: "experience", blocks: [{}, {}, {}] },
    { id: "skills" },
  ],
};

describe("author draft sizes", () => {
  it("counts a proposal's sections and blocks", () => {
    expect(proposalShape(proposal)).toEqual({ sections: 3, blocks: 5 });
    expect(proposalShape({ text: "no sections" })).toBeUndefined();
    expect(proposalShape(null)).toBeUndefined();
  });

  it("records a rejected proposal's size as two diagnostic counts", () => {
    expect(proposalSizeCounts(proposal)).toEqual([
      { code: "proposed_sections", count: 3 },
      { code: "proposed_blocks", count: 5 },
    ]);
    expect(proposalSizeCounts("not json")).toEqual([]);
  });

  it("compares the proposal with what grounding kept", () => {
    expect(
      authorDraftSizes({
        proposal,
        artifact: { sections: [{ blocks: [1, 2] }, { blocks: [1] }] },
        removedBlocks: 2,
        shortenedBlocks: 1,
        omittedRequiredSections: ["education"],
        revisedRejectedProposal: true,
      }),
    ).toEqual({
      proposedSections: 3,
      proposedBlocks: 5,
      keptSections: 2,
      keptBlocks: 3,
      removedBlocks: 2,
      shortenedBlocks: 1,
      omittedRequiredSections: 1,
      revisedRejectedProposal: true,
    });
  });
});
