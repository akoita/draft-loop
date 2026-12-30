import type { ApiSchemas } from "@draft-loop/client-core/api-client";

type ProfileVersion = ApiSchemas["CareerProfile"]["profile"];

export interface ReviewedCanonicalCandidateProfileSummary {
  readonly profileId: string;
  readonly version: number;
  readonly reviewedAt: string;
}

/** One saved profile (draft or reviewed), summarized at its latest version. */
export interface SavedCanonicalCandidateProfileSummary {
  readonly profileId: string;
  readonly latestVersion: number;
  readonly status: "draft" | "reviewed";
  readonly updatedAt: string;
  /** The latest reviewed version, when any version was reviewed. */
  readonly reviewedVersion?: number;
  /** Every saved version, oldest first. */
  readonly versions: readonly ProfileVersionEntry[];
}

/** One saved version, as the version history lists it. */
export interface ProfileVersionEntry {
  readonly version: number;
  readonly status: "draft" | "reviewed";
}

/** The versions a summary listed, plus the one just read when it was saved since. */
export function profileVersionsWith(
  versions: readonly ProfileVersionEntry[],
  read: ProfileVersionEntry,
): readonly ProfileVersionEntry[] {
  return [
    ...versions.filter(({ version }) => version < read.version),
    { version: read.version, status: read.status },
  ];
}

export interface ReviewedCanonicalCandidateProfileCatalogResult {
  readonly workspaceId: string;
  readonly profiles: readonly ReviewedCanonicalCandidateProfileSummary[];
}

export function reviewedCanonicalCandidateProfileChoice(
  profile: ReviewedCanonicalCandidateProfileSummary,
): string {
  return `${profile.profileId}@${profile.version}`;
}

/** Resolve a picker value only against the currently validated catalog. */
export function findReviewedCanonicalCandidateProfileChoice(
  choice: string,
  profiles: readonly ReviewedCanonicalCandidateProfileSummary[],
): ReviewedCanonicalCandidateProfileSummary | undefined {
  return profiles.find((profile) => reviewedCanonicalCandidateProfileChoice(profile) === choice);
}

/** Label for the saved-profile picker. */
export function savedCanonicalCandidateProfileLabel(
  summary: SavedCanonicalCandidateProfileSummary,
): string {
  return `${summary.profileId} · v${summary.latestVersion} · ${summary.status}`;
}

/**
 * The profile to open automatically: the most recent saved one, only when nothing is typed or
 * loaded yet. Summaries arrive newest first.
 */
export function defaultProfileToAutoload(
  summaries: readonly SavedCanonicalCandidateProfileSummary[],
  currentName: string,
  loadedProfileId: string | null | undefined,
): SavedCanonicalCandidateProfileSummary | undefined {
  if (currentName.trim() !== "" || (loadedProfileId !== null && loadedProfileId !== undefined))
    return undefined;
  return summaries[0];
}

/** Each saved profile's versions, oldest first. */
function profileHistories(
  records: readonly ApiSchemas["CareerProfile"][],
): readonly (readonly ProfileVersion[])[] {
  const histories = new Map<string, ProfileVersion[]>();
  for (const { profile } of records) {
    histories.set(profile.id, [...(histories.get(profile.id) ?? []), profile]);
  }
  return [...histories.values()].map((history) =>
    history.sort((left, right) => left.version - right.version),
  );
}

const byText = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0);

/**
 * The latest version of each saved profile an application can use: reviewed, with facts and no
 * open issue. Ordered by name.
 */
export function reviewedProfileCatalog(
  records: readonly ApiSchemas["CareerProfile"][],
): readonly ReviewedCanonicalCandidateProfileSummary[] {
  return profileHistories(records)
    .flatMap((history) => {
      const usable = history.findLast(
        ({ status, facts, issues }) =>
          status === "reviewed" &&
          facts.length > 0 &&
          issues.every((issue) => issue.status !== "open"),
      );
      return usable?.reviewedAt === undefined
        ? []
        : [{ profileId: usable.id, version: usable.version, reviewedAt: usable.reviewedAt }];
    })
    .sort((left, right) => byText(left.profileId, right.profileId));
}

/** Every saved profile, draft or reviewed, at its latest version, most recently changed first. */
export function savedProfileSummaries(
  records: readonly ApiSchemas["CareerProfile"][],
): readonly SavedCanonicalCandidateProfileSummary[] {
  return profileHistories(records)
    .flatMap((history) => {
      const latest = history.at(-1);
      if (latest === undefined) return [];
      const reviewed = history.findLast(({ status }) => status === "reviewed");
      return [
        {
          profileId: latest.id,
          latestVersion: latest.version,
          status: latest.status,
          updatedAt: latest.updatedAt,
          ...(reviewed === undefined ? {} : { reviewedVersion: reviewed.version }),
          versions: history.map(({ version, status }) => ({ version, status })),
        },
      ];
    })
    .sort(
      (left, right) =>
        Date.parse(right.updatedAt) - Date.parse(left.updatedAt) ||
        byText(left.profileId, right.profileId),
    );
}
