import { createArtifact, createArtifactVersion } from "@draft-loop/artifacts";
import { describe, expect, it } from "vitest";

import { asRoundRevision } from "./author-revision-version.js";

const content = {
  createdAt: "2026-12-19T10:00:00.000Z",
  language: "en",
  sections: [
    {
      id: "section-1",
      kind: "summary" as const,
      order: 0,
      title: "Summary",
      blocks: [{ id: "block-1", type: "paragraph" as const, text: "Engineer.", claimIds: [] }],
    },
  ],
  claims: [],
  decisions: [],
};

describe("a round's revision", () => {
  const roundStart = createArtifact({ ...content, id: "artifact-round-1" });
  const firstPatch = createArtifactVersion(roundStart, { ...content, id: "artifact-round-2" });

  it("keeps a single patch as it is", () => {
    expect(asRoundRevision(firstPatch, roundStart)).toBe(firstPatch);
  });

  it("puts a follow-up patch one version above the draft the round started from", () => {
    // A follow-up shares its execution, so its draft has the first patch's id and names it as parent.
    const followUp = createArtifactVersion(firstPatch, { ...content, id: "artifact-round-2" });
    expect(followUp).toMatchObject({ version: 3, parentVersionId: "artifact-round-2" });
    const revision = asRoundRevision(followUp, roundStart);
    expect(revision).toMatchObject({
      id: "artifact-round-2",
      version: 2,
      parentVersionId: "artifact-round-1",
    });
    expect(revision.sections).toEqual(followUp.sections);
  });
});
