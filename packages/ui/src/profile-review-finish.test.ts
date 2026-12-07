import { describe, expect, it, vi } from "vitest";
import type {
  CanonicalCandidateProfileFactResult,
  CanonicalCandidateProfileIssueResult,
  CanonicalCandidateProfileRecordResult,
} from "./bridge.js";
import {
  finishProfileReview,
  profileIssuesForFinish,
  projectProfileFinish,
} from "./profile-review-finish.js";

const fact: CanonicalCandidateProfileFactResult = {
  id: "f1",
  category: "skill",
  field: "skillName",
  value: "TypeScript",
  provenance: [
    {
      storeId: "store-1",
      knowledgeBaseId: "ckb-1",
      sourceId: "source-1",
      versionId: "version-1",
      kind: "candidate-provided",
    },
  ],
};

function issue(
  id: string,
  status: CanonicalCandidateProfileIssueResult["status"],
): CanonicalCandidateProfileIssueResult {
  return {
    id,
    code: "duplicate",
    severity: "error",
    status,
    message: "Check this.",
    factIds: [],
    sourceRefs: [],
  };
}

function record(
  status: "draft" | "reviewed",
  issues: readonly CanonicalCandidateProfileIssueResult[],
  facts: readonly CanonicalCandidateProfileFactResult[] = [fact],
): CanonicalCandidateProfileRecordResult {
  return {
    workspaceId: "workspace-1",
    profileId: "profile-1",
    version: 1,
    parentVersion: null,
    status,
    createdAt: "2026-12-07T10:00:00.000Z",
    updatedAt: "2026-12-07T10:00:00.000Z",
    reviewedAt: null,
    checksum: "a".repeat(64),
    facts,
    issues,
  };
}

function finish(
  saved: CanonicalCandidateProfileRecordResult,
  options: {
    readonly draftIssues?: readonly CanonicalCandidateProfileIssueResult[];
    readonly draftFacts?: readonly CanonicalCandidateProfileFactResult[];
    readonly editable?: boolean;
    readonly keepOpenPoints?: boolean;
    readonly listsAccomplishments?: boolean;
  } = {},
) {
  return projectProfileFinish({
    record: saved,
    draftFacts: options.draftFacts ?? saved.facts,
    draftIssues: options.draftIssues ?? saved.issues,
    editable: options.editable ?? true,
    keepOpenPoints: options.keepOpenPoints ?? true,
    listsAccomplishments: options.listsAccomplishments ?? true,
  });
}

describe("projectProfileFinish", () => {
  it("lets a simple display finish in one click, keeping open points as they are", () => {
    const saved = record("draft", [issue("a", "open"), issue("b", "open")]);
    const result = finish(saved);
    expect(result).toMatchObject({ kind: "ready", canFinish: true, openCount: 2, changed: false });
    expect(result.actionLabel).toBe("Finish and list my accomplishments");
    expect(result.detail).toBe(
      "2 issues found in your files will be kept as they are. You can look at them first, or finish now.",
    );
    expect(result.effect).toContain("one model call");
  });

  it("asks Show everything to answer each open point first", () => {
    const saved = record("draft", [issue("a", "open")]);
    const result = finish(saved, { keepOpenPoints: false });
    expect(result).toMatchObject({ kind: "points-left", canFinish: false, openCount: 1 });
    expect(result.detail).toBe("1 issue left to acknowledge or resolve.");
  });

  it("finishes once every point is answered, even before a save", () => {
    const saved = record("draft", [issue("a", "open")]);
    const result = finish(saved, {
      keepOpenPoints: false,
      draftIssues: [issue("a", "acknowledged")],
    });
    expect(result).toMatchObject({ kind: "ready", canFinish: true, changed: true });
    expect(result.detail).toBe(
      "Everything is checked. Finish so new applications use this profile.",
    );
  });

  it("names a plain finish when the host lists no accomplishments", () => {
    const result = finish(record("draft", []), { listsAccomplishments: false });
    expect(result.actionLabel).toBe("Finish review");
    expect(result.effect).toBe("Saves your choices and marks the profile reviewed.");
  });

  it("offers nothing for a reviewed, older or empty version", () => {
    expect(finish(record("reviewed", []))).toMatchObject({ kind: "reviewed", canFinish: false });
    expect(finish(record("draft", []), { editable: false })).toMatchObject({
      kind: "unavailable",
      canFinish: false,
    });
    expect(finish(record("draft", []), { draftFacts: [] })).toMatchObject({
      kind: "unavailable",
      canFinish: false,
    });
  });
});

describe("profileIssuesForFinish", () => {
  it("acknowledges open points on a simple display and keeps answered ones", () => {
    const issues = [issue("a", "open"), issue("b", "resolved")];
    expect(profileIssuesForFinish(issues, true).map((item) => item.status)).toEqual([
      "acknowledged",
      "resolved",
    ]);
  });

  it("returns the same list when nothing changes", () => {
    const answered = [issue("a", "acknowledged")];
    expect(profileIssuesForFinish(answered, true)).toBe(answered);
    const open = [issue("a", "open")];
    expect(profileIssuesForFinish(open, false)).toBe(open);
  });
});

describe("finishProfileReview", () => {
  function steps(saved: CanonicalCandidateProfileRecordResult) {
    const calls: string[] = [];
    return {
      calls,
      edit: vi.fn(async (input: { readonly expectedVersion: number }) => {
        calls.push(`edit@${input.expectedVersion}`);
        return { ...saved, version: saved.version + 1 };
      }),
      review: vi.fn(async (_profileId: string, version: number) => {
        calls.push(`review@${version}`);
        return { ...saved, version, status: "reviewed" as const };
      }),
      listAccomplishments: vi.fn(async () => {
        calls.push("list");
      }),
    };
  }

  it("saves the kept points, reviews the saved version, then lists accomplishments", async () => {
    const saved = record("draft", [issue("a", "open")]);
    const fake = steps(saved);
    const reviewed = await finishProfileReview(
      { record: saved, draftFacts: saved.facts, draftIssues: saved.issues, keepOpenPoints: true },
      fake,
    );
    expect(fake.calls).toEqual(["edit@1", "review@2", "list"]);
    expect(fake.edit.mock.calls[0]?.[0]).toMatchObject({
      patch: { issues: [{ id: "a", status: "acknowledged" }] },
    });
    expect(reviewed).toMatchObject({ version: 2, status: "reviewed" });
  });

  it("reviews without a save when nothing changed", async () => {
    const saved = record("draft", [issue("a", "resolved")]);
    const fake = steps(saved);
    await finishProfileReview(
      { record: saved, draftFacts: saved.facts, draftIssues: saved.issues, keepOpenPoints: true },
      fake,
    );
    expect(fake.calls).toEqual(["review@1", "list"]);
  });

  it("keeps the review done when the list does not start", async () => {
    const saved = record("draft", []);
    const fake = steps(saved);
    fake.listAccomplishments.mockRejectedValueOnce(new Error("limit reached"));
    await expect(
      finishProfileReview(
        { record: saved, draftFacts: saved.facts, draftIssues: saved.issues, keepOpenPoints: true },
        fake,
      ),
    ).resolves.toMatchObject({ status: "reviewed" });
  });
});
