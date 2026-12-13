import { applyCandidateEdits, type RunSnapshot } from "@draft-loop/orchestrator";
import { describe, expect, it } from "vitest";

import { reviewArtifact } from "./review-state.js";

type DraftArtifact = NonNullable<RunSnapshot["artifact"]>;

const draft = {
  schemaVersion: 1,
  id: "artifact-1",
  version: 1,
  parentVersionId: null,
  createdAt: "2026-12-10T04:00:00.000Z",
  language: "en",
  sections: [
    {
      id: "experience",
      title: "Experience",
      kind: "experience",
      order: 0,
      blocks: [
        { id: "block-1", type: "bullet", text: "Built synthetic tools.", claimIds: [] },
        { id: "block-2", type: "bullet", text: "Ran synthetic reviews.", claimIds: [] },
      ],
    },
  ],
  claims: [],
  decisions: [],
} as unknown as DraftArtifact;

const addition = { additionId: "a1", afterBlockId: "block-1", text: "Led a synthetic team." };

describe("lines the person added, in the review state", () => {
  it("shows a recorded addition after its block, with its anchor", () => {
    const state = reviewArtifact(draft, {
      decisions: {},
      rationales: {},
      edits: {},
      additions: [addition],
      history: [],
    });

    expect(state.sections[0]?.blocks.map((block) => block.id)).toEqual([
      "block-1",
      "candidate-added-a1",
      "block-2",
    ]);
    expect(state.sections[0]?.blocks[1]).toEqual({
      id: "candidate-added-a1",
      type: "bullet",
      text: "Led a synthetic team.",
      claimIds: [],
      added: { additionId: "a1", afterBlockId: "block-1" },
    });
  });

  it("marks a line approval added, without an anchor", () => {
    const approved = applyCandidateEdits(draft, [], "2026-12-10T05:00:00.000Z", [
      { ...addition, evidence: [] },
    ]);
    if (approved === null) throw new Error("Expected a version.");
    const state = reviewArtifact(approved, {
      decisions: {},
      rationales: {},
      edits: {},
      history: [],
    });

    expect(state.sections[0]?.blocks[1]).toMatchObject({
      id: "candidate-added-a1",
      added: { additionId: "a1" },
    });
    expect(state.sections[0]?.blocks[0]?.added).toBeUndefined();
  });
});
