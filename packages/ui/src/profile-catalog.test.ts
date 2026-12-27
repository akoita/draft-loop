import { describe, expect, it } from "vitest";

import {
  defaultProfileToAutoload,
  parseReviewedCanonicalCandidateProfileCatalogResult,
  type SavedCanonicalCandidateProfileSummary,
  savedCanonicalCandidateProfileLabel,
} from "./profile-catalog.js";

describe("saved canonical candidate profile summaries", () => {
  const summaries: readonly SavedCanonicalCandidateProfileSummary[] = [
    {
      profileId: "writer",
      latestVersion: 3,
      status: "draft",
      updatedAt: "2026-09-30T12:00:00.000Z",
      reviewedVersion: 2,
    },
    {
      profileId: "engineer",
      latestVersion: 1,
      status: "reviewed",
      updatedAt: "2026-09-29T12:00:00.000Z",
      reviewedVersion: 1,
    },
  ];

  it("rejects malformed, duplicate, unordered, and inconsistent summaries", () => {
    const [first, second] = summaries;
    if (first === undefined || second === undefined) throw new Error("fixture");
    for (const bad of [
      [{ ...first, extra: true }],
      [{ ...first, status: "published" }],
      [{ ...first, latestVersion: 0 }],
      [{ ...first, updatedAt: "not a date" }],
      [{ ...first, profileId: "bad id" }],
      [{ ...first, reviewedVersion: 4 }],
      [{ ...second, reviewedVersion: undefined, status: "reviewed" }],
      [first, first],
      [second, first],
      Array.from({ length: 257 }, (_, index) => ({ ...first, profileId: `p${index}` })),
    ]) {
      expect(() =>
        parseReviewedCanonicalCandidateProfileCatalogResult(
          { workspaceId: "workspace-a", profiles: [], summaries: bad },
          "workspace-a",
        ),
      ).toThrow();
    }
  });

  it("labels summaries and auto-loads only the most recent one into an empty workspace", () => {
    expect(summaries[0] && savedCanonicalCandidateProfileLabel(summaries[0])).toBe(
      "writer · v3 · draft",
    );
    expect(defaultProfileToAutoload(summaries, "", null)).toBe(summaries[0]);
    expect(defaultProfileToAutoload(summaries, "  ", undefined)).toBe(summaries[0]);
    expect(defaultProfileToAutoload(summaries, "typed", null)).toBeUndefined();
    expect(defaultProfileToAutoload(summaries, "", "engineer")).toBeUndefined();
    expect(defaultProfileToAutoload([], "", null)).toBeUndefined();
  });
});
