import { describe, expect, it } from "vitest";
import { reportCallEvidence, summarizeCallEvidence } from "./run-call-evidence.js";

const secretText = "Led the fictional Harbourline migration";
const chunk = (id: string, sourceId: string, checksum: string) => ({
  id,
  sourceId,
  checksum,
  // A real chunk carries its text; the record must never keep it.
  text: secretText,
  workspaceId: "workspace-1",
  ordinal: 0,
  lineStart: 1,
  lineEnd: 2,
  rank: 1,
});

const evidence = [
  chunk("chunk-a", "source-1", "version-1"),
  chunk("profile-fact-abc", "source-1", "version-1"),
  chunk("chunk-b", "source-2", "version-7"),
  chunk("chunk-a", "source-1", "version-1"),
];

describe("call evidence references", () => {
  it("groups distinct items under their pinned source version", () => {
    const summary = summarizeCallEvidence(
      { call: "writer", role: "author", round: 2, retrievedEvidence: evidence },
      false,
    );
    expect(summary).toEqual({
      call: "writer",
      role: "author",
      round: 2,
      itemCount: 3,
      sources: [
        { sourceId: "source-1", version: "version-1", itemIds: ["chunk-a", "profile-fact-abc"] },
        { sourceId: "source-2", version: "version-7", itemIds: ["chunk-b"] },
      ],
    });
  });

  it("keeps two versions of one source apart", () => {
    const summary = summarizeCallEvidence(
      {
        call: "critic",
        role: "critic",
        round: 1,
        retrievedEvidence: [chunk("a", "source-1", "v1"), chunk("b", "source-1", "v2")],
      },
      false,
    );
    expect(summary.sources.map(({ version }) => version)).toEqual(["v1", "v2"]);
  });

  it("names a whole pinned source by its version and count instead of every id", () => {
    const summary = summarizeCallEvidence(
      { call: "plan", role: "author", retrievedEvidence: evidence },
      true,
    );
    expect(summary.sources).toEqual([
      { sourceId: "source-1", version: "version-1", whole: true, itemCount: 2 },
      { sourceId: "source-2", version: "version-7", whole: true, itemCount: 1 },
    ]);
    expect(summary).not.toHaveProperty("round");
  });

  it("never fails the call when the record cannot be written", async () => {
    await expect(
      reportCallEvidence(
        async () => {
          throw new Error("history is down");
        },
        { runId: "run-1", call: "critic", role: "critic", round: 1, retrievedEvidence: [] },
      ),
    ).resolves.toBeUndefined();
  });
});
