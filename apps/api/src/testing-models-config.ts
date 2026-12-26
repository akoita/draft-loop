import { ApiConfigError } from "./config.js";

/**
 * Reads `DRAFT_LOOP_TESTING_MODELS`: `on` offers the presets built on testing-only models, such as
 * Economy, which a test environment needs (#4117). Unset or `off`, no preset uses one; a person can
 * still pick such a model in a custom pair, where the screens warn about it.
 */
export function readTestingModels(env: NodeJS.ProcessEnv): boolean {
  const value = (env.DRAFT_LOOP_TESTING_MODELS ?? "").trim();
  if (value === "" || value === "off") return false;
  if (value === "on") return true;
  throw new ApiConfigError("DRAFT_LOOP_TESTING_MODELS must be on or off.");
}
