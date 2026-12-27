/**
 * Bridge contract for career profile freshness (ADR 0010).
 *
 * Freshness says whether the reviewed career profile is current with the career evidence. It
 * crosses the bridge as a state and counts only: no source names, ids, text or paths.
 */

export const profileFreshnessStates = [
  "not-generated",
  "up-to-date",
  "update-available",
  "review-pending",
  "unavailable",
] as const;
export type ProfileFreshnessState = (typeof profileFreshnessStates)[number];

export interface ProfileFreshnessInput {
  readonly workspaceId: string;
  readonly profileId: string;
}

/**
 * - `not-generated`: no version exists.
 * - `up-to-date`: the newest version is reviewed and matches the career evidence.
 * - `update-available`: sources were added, changed or retired since the newest reviewed version.
 * - `review-pending`: the newest version is a draft; `reviewedVersion` is the last reviewed one.
 * - `unavailable`: the comparison cannot be made; the version is null when the host cannot say.
 */
export interface ProfileFreshnessResult {
  readonly workspaceId: string;
  readonly profileId: string;
  readonly state: ProfileFreshnessState;
  /** The newest saved version; null before the first version or when the host cannot say. */
  readonly version: number | null;
  /** The last reviewed version, only while a newer draft awaits review; otherwise null. */
  readonly reviewedVersion: number | null;
  /** Counts are zero unless the state is `update-available`. */
  readonly newSourceCount: number;
  readonly changedSourceCount: number;
  readonly removedSourceCount: number;
}
