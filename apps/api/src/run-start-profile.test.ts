import type { ApplicationService } from "@draft-loop/application";
import { describe, expect, it, vi } from "vitest";

import {
  beginWithDefaultProfile,
  defaultRunStartProfile,
  profileNotCurrentMessage,
} from "./run-start-profile.js";

type Versions = Awaited<ReturnType<ApplicationService["listCanonicalCandidateProfileVersions"]>>;

// Fictional profiles only.
const record = (version: number, status: "draft" | "reviewed", reviewedAt?: string) =>
  ({
    checksum: "c".repeat(64),
    profile: {
      id: "profile-1",
      version,
      status,
      updatedAt: `2026-01-0${version}T00:00:00.000Z`,
      ...(reviewedAt === undefined ? {} : { reviewedAt }),
    },
  }) as unknown as Versions[number];

const service = (versions: Versions) => ({
  listCanonicalCandidateProfileVersions: async () => versions,
});

describe("the profile a run starts from when the request names none (#3814)", () => {
  it("is the newest reviewed version, never a later draft", async () => {
    const versions = [
      record(1, "reviewed", "2026-01-01T10:00:00.000Z"),
      record(2, "reviewed", "2026-01-02T10:00:00.000Z"),
      record(3, "draft"),
    ];
    expect(await defaultRunStartProfile(service(versions), "/root")).toEqual({
      profileId: "profile-1",
      version: 2,
    });
  });

  it("is none when no version is reviewed", async () => {
    expect(await defaultRunStartProfile(service([record(1, "draft")]), "/root")).toBeUndefined();
    expect(await defaultRunStartProfile(service([]), "/root")).toBeUndefined();
  });

  it("begins with the default profile, and unchanged without one", async () => {
    const begin = vi.fn(async (command: object) => command);
    const profile = { profileId: "profile-1", version: 2 };
    expect(await beginWithDefaultProfile({ root: "/root" }, profile, begin)).toEqual({
      root: "/root",
      candidateProfile: profile,
    });
    expect(await beginWithDefaultProfile({ root: "/root" }, undefined, begin)).toEqual({
      root: "/root",
    });
  });

  it("begins without a pin when the default is not bound to the knowledge selection", async () => {
    const begin = vi.fn(async (command: { candidateProfile?: unknown }) => {
      if (command.candidateProfile !== undefined) throw new Error(profileNotCurrentMessage);
      return "started";
    });
    const started = await beginWithDefaultProfile(
      { root: "/root" },
      { profileId: "profile-1", version: 2 },
      begin,
    );
    expect(started).toBe("started");
    expect(begin).toHaveBeenCalledTimes(2);
  });

  it("passes any other refusal on", async () => {
    const begin = async () => {
      throw new Error("The selected opportunity brief version was not found.");
    };
    await expect(
      beginWithDefaultProfile({ root: "/root" }, { profileId: "profile-1", version: 2 }, begin),
    ).rejects.toThrow("opportunity brief");
  });
});
