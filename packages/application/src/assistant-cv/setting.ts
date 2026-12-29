export const assistantCvSetting = "DRAFT_LOOP_ASSISTANT_CV";

/** Whether the candidate's own assistant may read a CV's material and send the CV; off by default. */
export function assistantCvEnabled(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return environment[assistantCvSetting]?.trim().toLowerCase() === "on";
}
