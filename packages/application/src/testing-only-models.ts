/**
 * Models that check the workflow cheaply but do not write or review a CV someone will send
 * (#4117): on the same job they leave out much more of the candidate's experience than the
 * Balanced pair. No default uses them, a server offers their presets only when it says so, and
 * every screen that lets a person pick one warns first. A newer version of a family is not listed
 * until it is measured, so each entry is an exact model id.
 */
const testingOnlyModelIds: ReadonlySet<string> = new Set([
  "claude-haiku-5-5",
  "claude-sonnet-4-5",
  "gpt-6-luna",
  "gpt-5.6-luna",
  "zai-org/GLM-5.3-Flash",
  "gemini-3.7-flash",
  "gemini-3.8-flash",
  "mistral-5-flash",
  "mistral-5-nano",
]);

/** Whether a model is for testing and development only. */
export function isTestingOnlyModel(modelId: string): boolean {
  return testingOnlyModelIds.has(modelId.trim());
}
