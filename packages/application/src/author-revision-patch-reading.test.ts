import type { DraftArtifact } from "@draft-loop/schemas";
import { authorRevisionPatchSchema, maximumAuthorRevisionEdits } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { readAuthorRevisionPatch } from "./author-revision-patch-reading.js";

const draft = {
  sections: [
    { id: "section-summary", blocks: [{ id: "block-summary" }] },
    { id: "section-experience", blocks: [{ id: "block-first" }, { id: "block-last" }] },
  ],
} as unknown as Pick<DraftArtifact, "sections">;

const line = {
  type: "bullet",
  text: "Built the deployment tooling.",
  claims: [
    { text: "Built the deployment tooling.", substantive: true, evidenceChunkIds: ["chunk-1"] },
  ],
};
const none = { blockId: null, sectionId: null, afterBlockId: null, block: null, findingIds: [] };
const replacement = { ...none, op: "replace", blockId: "block-first", block: line };

describe("readAuthorRevisionPatch", () => {
  it("returns a well-formed patch unchanged", () => {
    expect(readAuthorRevisionPatch({ edits: [replacement] }, draft)).toEqual({
      ok: true,
      edits: [replacement],
      unreadableEdits: 0,
    });
  });

  it.each([
    [
      "a replace that also names its section",
      { ...replacement, sectionId: "section-experience", afterBlockId: "block-summary" },
      replacement,
    ],
    [
      "a delete that repeats the block it removes",
      { ...none, op: "delete", blockId: "block-last", block: line },
      { ...none, op: "delete", blockId: "block-last" },
    ],
    [
      "an insert that names its position as the block to change",
      {
        ...none,
        op: "insert",
        sectionId: "section-experience",
        blockId: "block-first",
        block: line,
      },
      {
        ...none,
        op: "insert",
        sectionId: "section-experience",
        afterBlockId: "block-first",
        block: line,
      },
    ],
    [
      "an insert that leaves out the section of the block it follows",
      { ...none, op: "insert", afterBlockId: "block-last", block: line },
      {
        ...none,
        op: "insert",
        sectionId: "section-experience",
        afterBlockId: "block-last",
        block: line,
      },
    ],
    [
      "one evidence id cited twice, an unknown member and no finding ids",
      {
        op: "replace",
        blockId: "block-first",
        note: "reworded",
        block: {
          ...line,
          claims: [{ ...line.claims[0], evidenceChunkIds: ["chunk-1", "chunk-1", ""] }],
        },
      },
      replacement,
    ],
  ])("reads %s", (_name, written, read) => {
    const output = { edits: [written] };
    expect(authorRevisionPatchSchema.safeParse(output).success).toBe(false);
    expect(readAuthorRevisionPatch(output, draft)).toEqual({
      ok: true,
      edits: [read],
      unreadableEdits: 0,
    });
  });

  it("leaves out and counts only the edits that say nothing usable", () => {
    const edits = [
      replacement,
      { ...none, op: "replace", blockId: "block-last" },
      { ...none, op: "insert", block: line },
      { ...none, op: "move", blockId: "block-last" },
      "delete block-last",
    ];
    expect(readAuthorRevisionPatch({ edits }, draft)).toEqual({
      ok: true,
      edits: [replacement],
      unreadableEdits: 4,
    });
  });

  it("keeps the first edits of a patch longer than the limit", () => {
    const edits = Array.from({ length: maximumAuthorRevisionEdits + 2 }, () => replacement);
    const read = readAuthorRevisionPatch({ edits }, draft);
    expect(read.ok && [read.edits.length, read.unreadableEdits]).toEqual([
      maximumAuthorRevisionEdits,
      2,
    ]);
  });

  it.each([
    ["empty-patch", { edits: [] }],
    ["malformed-patch", { edits: "not edits" }],
    ["malformed-patch", { sections: [] }],
    ["malformed-patch", { edits: [{ ...none, op: "replace", blockId: "block-first" }] }],
  ])("refuses a patch with nothing to apply as %s", (reason, output) => {
    expect(readAuthorRevisionPatch(output, draft)).toEqual({ ok: false, reason });
  });
});
