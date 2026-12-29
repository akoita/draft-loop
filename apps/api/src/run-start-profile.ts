import type { ApplicationService } from "@draft-loop/application";
import { latestReviewedProfile } from "@draft-loop/application/agent-profile-suggestions";

/*
 * The career profile a run starts from when the request names none (#3814). The shared screens
 * choose a profile only before a first run or after a stop, and an agent's start never names
 * one, so such a run pinned no profile: the writer got no profile facts and the CV selection
 * step was skipped. The API now pins the workspace's newest reviewed version instead.
 */

export interface RunStartProfile {
  readonly profileId: string;
  readonly version: number;
}

/** What `begin` refuses a profile with when its knowledge base is no longer selected. */
export const profileNotCurrentMessage =
  "The selected candidate profile is not bound to the current candidate knowledge selection.";

/** The workspace's newest reviewed profile version, or undefined when none is reviewed. */
export async function defaultRunStartProfile(
  service: Pick<ApplicationService, "listCanonicalCandidateProfileVersions">,
  root: string,
): Promise<RunStartProfile | undefined> {
  const versions = await service.listCanonicalCandidateProfileVersions({ root });
  const profile = latestReviewedProfile(versions.map((record) => record.profile));
  return profile === undefined ? undefined : { profileId: profile.id, version: profile.version };
}

/**
 * Begins the run with the default profile, also when the documents changed since its review. One
 * read from a knowledge base that is no longer selected is dropped and the run begins without a
 * pin: the caller chose no profile, so the refusal would name a choice they never made.
 */
export async function beginWithDefaultProfile<Command extends object, Result>(
  command: Command,
  profile: RunStartProfile | undefined,
  begin: (command: Command & { readonly candidateProfile?: RunStartProfile }) => Promise<Result>,
): Promise<Result> {
  if (profile === undefined) return begin(command);
  try {
    return await begin({ ...command, candidateProfile: { ...profile } });
  } catch (error) {
    if (error instanceof Error && error.message === profileNotCurrentMessage) return begin(command);
    throw error;
  }
}
