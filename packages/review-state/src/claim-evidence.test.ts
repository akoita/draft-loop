import type { RunSnapshot } from "@draft-loop/orchestrator";
import { describe, expect, it } from "vitest";

import { reviewArtifact, shownEvidencePerClaim } from "./review-state.js";

type DraftArtifact = NonNullable<RunSnapshot["artifact"]>;

const noDecisions = { decisions: {}, rationales: {}, edits: {}, history: [] };

const draftWith = (evidence: readonly { sourcePath: string; excerpt: string }[]) =>
  ({
    schemaVersion: 1,
    id: "artifact-1",
    version: 1,
    parentVersionId: null,
    createdAt: "2026-12-10T04:00:00.000Z",
    language: "en",
    sections: [],
    claims: [{ id: "claim-1", text: "Built synthetic tools.", status: "supported", evidence }],
    decisions: [],
  }) as unknown as DraftArtifact;

describe("a claim's evidence in the review state", () => {
  it("sends the first few distinct excerpts and counts the rest", () => {
    const evidence = Array.from({ length: 40 }, (_, index) => ({
      sourcePath: "sources.md",
      excerpt: `Synthetic passage ${index % 10}.`,
    }));
    const [claim] = reviewArtifact(draftWith(evidence), noDecisions).claims;

    expect(claim?.evidence.map((item) => item.excerpt)).toEqual([
      "Synthetic passage 0.",
      "Synthetic passage 1.",
      "Synthetic passage 2.",
    ]);
    expect(claim?.evidence).toHaveLength(shownEvidencePerClaim);
    expect(claim?.moreEvidence).toBe(10 - shownEvidencePerClaim);
  });

  it("sends every excerpt of a claim with few, and no count", () => {
    const [claim] = reviewArtifact(
      draftWith([{ sourcePath: "cv.md", excerpt: "One passage." }]),
      noDecisions,
    ).claims;
    expect(claim?.evidence).toHaveLength(1);
    expect(claim).not.toHaveProperty("moreEvidence");
  });
});
