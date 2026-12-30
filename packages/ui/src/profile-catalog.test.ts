import type { ApiSchemas } from "@draft-loop/client-core/api-client";
import { describe, expect, it } from "vitest";

import {
  defaultProfileToAutoload,
  profileVersionsWith,
  reviewedProfileCatalog,
  type SavedCanonicalCandidateProfileSummary,
  savedCanonicalCandidateProfileLabel,
  savedProfileSummaries,
} from "./profile-catalog.js";

describe("saved canonical candidate profile summaries", () => {
  const summaries: readonly SavedCanonicalCandidateProfileSummary[] = [
    {
      profileId: "writer",
      latestVersion: 3,
      status: "draft",
      updatedAt: "2026-09-30T12:00:00.000Z",
      reviewedVersion: 2,
      versions: [],
    },
    {
      profileId: "engineer",
      latestVersion: 1,
      status: "reviewed",
      updatedAt: "2026-09-29T12:00:00.000Z",
      reviewedVersion: 1,
      versions: [],
    },
  ];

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

type Profile = ApiSchemas["CareerProfile"]["profile"];

function saved(
  id: string,
  version: number,
  status: Profile["status"],
  overrides: Partial<Profile> = {},
): ApiSchemas["CareerProfile"] {
  const at = "2026-09-30T12:00:00.000Z";
  return {
    workspaceId: "workspace-a",
    checksum: "a".repeat(64),
    profile: {
      schemaVersion: 1,
      id,
      version,
      parentVersion: version === 1 ? null : version - 1,
      status,
      createdAt: at,
      updatedAt: at,
      ...(status === "reviewed" ? { reviewedAt: at } : {}),
      facts: [
        { id: "fact-1", category: "role", field: "title", value: "Engineer", provenance: [] },
      ],
      issues: [],
      ...overrides,
    },
  };
}

describe("reviewed profile catalog", () => {
  it("offers the latest usable reviewed version per name", () => {
    const issue = {
      id: "issue-1",
      code: "duplicate",
      severity: "warning",
      status: "open",
      message: "Twice",
      factIds: [],
      sourceRefs: [],
    } as const;
    expect(
      reviewedProfileCatalog([
        saved("writer", 2, "draft"),
        saved("writer", 1, "reviewed"),
        saved("empty", 1, "reviewed", { facts: [] }),
        saved("open-issue", 1, "reviewed", { issues: [issue] }),
        saved("engineer", 1, "reviewed"),
        saved("engineer", 2, "reviewed"),
      ]),
    ).toEqual([
      { profileId: "engineer", version: 2, reviewedAt: "2026-09-30T12:00:00.000Z" },
      { profileId: "writer", version: 1, reviewedAt: "2026-09-30T12:00:00.000Z" },
    ]);
  });

  it("summarizes every profile, draft-only ones too, at its latest version, newest first", () => {
    expect(
      savedProfileSummaries([
        saved("engineer", 1, "reviewed", { updatedAt: "2026-09-28T12:00:00.000Z" }),
        saved("engineer", 2, "draft", { updatedAt: "2026-09-29T12:00:00.000Z" }),
        saved("writer", 1, "draft"),
      ]),
    ).toEqual([
      {
        profileId: "writer",
        latestVersion: 1,
        status: "draft",
        updatedAt: "2026-09-30T12:00:00.000Z",
        versions: [{ version: 1, status: "draft" }],
      },
      {
        profileId: "engineer",
        latestVersion: 2,
        status: "draft",
        updatedAt: "2026-09-29T12:00:00.000Z",
        reviewedVersion: 1,
        versions: [
          { version: 1, status: "reviewed" },
          { version: 2, status: "draft" },
        ],
      },
    ]);
  });

  it("lists a version saved after the summary was read", () => {
    const listed = [
      { version: 1, status: "reviewed" },
      { version: 2, status: "draft" },
    ] as const;
    expect(profileVersionsWith(listed, { version: 2, status: "draft" })).toEqual(listed);
    expect(profileVersionsWith(listed, { version: 3, status: "reviewed" })).toEqual([
      ...listed,
      { version: 3, status: "reviewed" },
    ]);
  });
});
