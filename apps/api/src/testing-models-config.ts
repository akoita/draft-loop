import { readRetainedModels } from "@draft-loop/model-gateway";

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

/** `DRAFT_LOOP_RETAINED_MODELS`, which the worker reads too, refused with the API's own error. */
export function readApiRetainedModels(env: NodeJS.ProcessEnv): boolean {
  try {
    return readRetainedModels(env);
  } catch (error) {
    throw new ApiConfigError((error as Error).message);
  }
}
