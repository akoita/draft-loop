export const writingLoopSetting = "DRAFT_LOOP_WRITING_LOOP";

/** Whether CVs are written by the writing loop (#4188) instead of the drafting step; off by default. */
export function writingLoopEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env[writingLoopSetting]?.trim().toLowerCase() === "on";
}

export const sharedEvidenceSetting = "DRAFT_LOOP_SHARED_EVIDENCE";

/**
 * Whether the writing loop sends the career evidence first and in its short form, so a person's
 * next CV can read it from the provider's cache; off by default.
 */
export function sharedEvidenceEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env[sharedEvidenceSetting]?.trim().toLowerCase() === "on";
}

export const foundCitationsSetting = "DRAFT_LOOP_FOUND_CITATIONS";

/** Whether code adds the citation a line most likely forgot before it is read; off by default. */
export function foundCitationsEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env[foundCitationsSetting]?.trim().toLowerCase() === "on";
}
