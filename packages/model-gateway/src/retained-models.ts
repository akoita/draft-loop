import { isContentRetainedModel } from "@draft-loop/domain/content-retained-models";
import { ProviderAdapterError } from "@draft-loop/providers";

/**
 * Redakloop tells people that its model providers do not keep their material (ADR 0011, D5), so no
 * route calls a model whose provider does, unless the deployment allows it.
 *
 * Reads `DRAFT_LOOP_RETAINED_MODELS`: `on` lets the deployment offer and call these models. Unset or
 * `off`, it does neither. Any other value is an error, so a typing mistake never turns it on.
 */
export function readRetainedModels(env: NodeJS.ProcessEnv): boolean {
  const value = (env.DRAFT_LOOP_RETAINED_MODELS ?? "").trim();
  if (value === "" || value === "off") return false;
  if (value === "on") return true;
  throw new RangeError("DRAFT_LOOP_RETAINED_MODELS must be on or off.");
}

/** Refuses a call on a retained model before anything is sent. */
export function refuseRetainedModel(modelId: string): void {
  if (!isContentRetainedModel(modelId)) return;
  throw new ProviderAdapterError(
    "anthropic",
    "invalid-request",
    "The provider keeps what is sent to this model for 30 days, so this server does not use it.",
    { retryable: false, diagnostics: [{ code: "model_retains_content", path: "model" }] },
  );
}
