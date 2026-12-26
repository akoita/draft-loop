export const writingLoopSetting = "DRAFT_LOOP_WRITING_LOOP";

/** Whether CVs are written by the writing loop (#4188) instead of the drafting step; off by default. */
export function writingLoopEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env[writingLoopSetting]?.trim().toLowerCase() === "on";
}
