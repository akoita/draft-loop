import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";

/** The newest reviewed version of the profile, whatever drafts came after it. */
export function newestReviewedProfile(
  versions: readonly CanonicalCandidateProfileVersionRecord[],
  profileId: string,
): CanonicalCandidateProfileVersionRecord | undefined {
  return versions
    .filter(({ profile }) => profile.id === profileId && profile.status === "reviewed")
    .sort((left, right) => right.profile.version - left.profile.version)[0];
}
