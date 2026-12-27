import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ProfileFreshnessResult } from "./bridge.js";
import { HomeView, ProfileFreshnessNote } from "./home.js";
import type { HomeProfileStatus } from "./home-model.js";
import type { HostProfileCapabilities } from "./native.js";
import {
  loadProfileFreshness,
  profileFreshnessChangeText,
  profileFreshnessPresentation,
} from "./profile-freshness.js";

const upToDate: ProfileFreshnessResult = { state: "up-to-date", version: 3 };

const changed = (counts: {
  readonly newSourceCount?: number;
  readonly changedSourceCount?: number;
  readonly removedSourceCount?: number;
}) =>
  ({
    state: "update-available",
    version: 3,
    newSourceCount: 0,
    changedSourceCount: 0,
    removedSourceCount: 0,
    ...counts,
  }) as const;

const reviewed: HomeProfileStatus = { kind: "reviewed", version: 3 };

describe("profile freshness wording", () => {
  it("lists each kind of change with the noun after the last count", () => {
    expect(profileFreshnessChangeText(changed({ newSourceCount: 2, changedSourceCount: 1 }))).toBe(
      "2 new, 1 updated source",
    );
    expect(profileFreshnessChangeText(changed({ newSourceCount: 1 }))).toBe("1 new source");
    expect(profileFreshnessChangeText(changed({ removedSourceCount: 3 }))).toBe(
      "3 retired sources",
    );
    expect(
      profileFreshnessChangeText(
        changed({ newSourceCount: 1, changedSourceCount: 2, removedSourceCount: 4 }),
      ),
    ).toBe("1 new, 2 updated, 4 retired sources");
  });

  it("says up to date for a reviewed profile that matches the evidence", () => {
    expect(profileFreshnessPresentation(reviewed, upToDate)).toEqual({
      tone: "ready",
      text: "Up to date with your career evidence",
    });
  });

  it("offers an update when the evidence changed", () => {
    expect(
      profileFreshnessPresentation(reviewed, changed({ newSourceCount: 2, changedSourceCount: 1 })),
    ).toEqual({
      tone: "attention",
      text: "Career evidence changed: 2 new, 1 updated source",
      action: "Update profile",
    });
  });

  it("asks for the review of a draft newer than the reviewed profile", () => {
    expect(
      profileFreshnessPresentation(reviewed, {
        state: "review-pending",
        version: 4,
        reviewedVersion: 3,
      })?.text,
    ).toBe("Draft version 4 awaiting your review");
  });

  it("stays silent when it has nothing reliable to say", () => {
    for (const profile of [
      { kind: "none" },
      { kind: "draft", version: 4 },
      { kind: "loading" },
      { kind: "unsupported" },
      { kind: "unavailable" },
      { kind: "failed", version: 1 },
    ] as const) {
      expect(profileFreshnessPresentation(profile, upToDate)).toBeUndefined();
    }
    expect(profileFreshnessPresentation(reviewed, undefined)).toBeUndefined();
    expect(
      profileFreshnessPresentation(reviewed, { state: "unavailable", version: 3 }),
    ).toBeUndefined();
  });
});

describe("profile freshness loading", () => {
  const capabilities = (
    read: HostProfileCapabilities["getCandidateProfileFreshness"],
  ): HostProfileCapabilities => (read === undefined ? {} : { getCandidateProfileFreshness: read });

  it("passes the workspace and profile ids to the host", async () => {
    const calls: string[][] = [];
    const answer = upToDate;
    await expect(
      loadProfileFreshness(
        capabilities(async (workspaceId, profileId) => {
          calls.push([workspaceId, profileId]);
          return answer;
        }),
        "workspace-1",
        "profile-1",
      ),
    ).resolves.toBe(answer);
    expect(calls).toEqual([["workspace-1", "profile-1"]]);
  });

  it("answers nothing when the host lacks the command or fails", async () => {
    await expect(
      loadProfileFreshness(capabilities(undefined), "workspace-1", "profile-1"),
    ).resolves.toBeUndefined();
    await expect(
      loadProfileFreshness(
        capabilities(async () => {
          throw new Error("boom");
        }),
        "workspace-1",
        "profile-1",
      ),
    ).resolves.toBeUndefined();
  });
});

describe("profile freshness on Home", () => {
  function home(profile: HomeProfileStatus, freshness: ProfileFreshnessResult | undefined) {
    const presentation = profileFreshnessPresentation(profile, freshness);
    return renderToStaticMarkup(
      <HomeView
        workspaceTitle={<h1>Job search 2026</h1>}
        profile={profile}
        evidence={{ kind: "none" }}
        legacyEvidenceSourceCount={0}
        applications={{ status: "ready", applications: [] }}
        now={new Date("2026-10-08T12:00:00.000Z")}
        onOpenApplication={() => undefined}
        onOpenApplications={() => undefined}
        onManageProfile={() => undefined}
        onManageEvidence={() => undefined}
        {...(presentation === undefined
          ? {}
          : {
              profileFreshness: (
                <ProfileFreshnessNote presentation={presentation} onAction={() => undefined} />
              ),
            })}
      />,
    );
  }

  it("shows the up to date line without an action", () => {
    const html = home(reviewed, upToDate);
    expect(html).toContain("Up to date with your career evidence");
    expect(html).toContain("home-freshness-ready");
    expect(html).not.toContain("home-freshness-action");
  });

  it("shows the changed-evidence line with the update action", () => {
    const html = home(reviewed, changed({ newSourceCount: 2, changedSourceCount: 1 }));
    expect(html).toContain("Career evidence changed: 2 new, 1 updated source");
    expect(html).toMatch(/<button[^>]*home-freshness-action[^>]*>Update profile<\/button>/u);
    expect(html).toContain("home-freshness-attention");
  });

  it.each<HomeProfileStatus>([{ kind: "draft", version: 2 }, { kind: "none" }])(
    "adds no line before the first review, when the %j status already says it",
    (profile) => {
      expect(home(profile, undefined)).not.toContain("home-freshness");
    },
  );

  it("shows no freshness line while the profile is loading", () => {
    expect(home({ kind: "loading" }, undefined)).not.toContain("home-freshness");
  });

  it("disables the action while a workspace operation runs", () => {
    const html = renderToStaticMarkup(
      <ProfileFreshnessNote
        presentation={{ tone: "attention", text: "x", action: "Update profile" }}
        disabled
        onAction={() => undefined}
      />,
    );
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Update profile<\/button>/u);
  });
});
