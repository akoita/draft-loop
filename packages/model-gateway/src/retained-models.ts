import { ProviderAdapterError } from "@draft-loop/providers";

/**
 * Claude models Anthropic serves only with 30-day retention of prompts and answers, on the Claude
 * API and on cloud platforms alike. Redakloop tells people that its model providers do not keep
 * their material (ADR 0011, D5), so no route of the service calls one of these models.
 */
const retainedClaudeModelIds: ReadonlySet<string> = new Set(["claude-opus-5-6"]);

/** Whether the provider keeps what is sent to this Claude model. */
export function isRetainedClaudeModel(modelId: string): boolean {
  return retainedClaudeModelIds.has(modelId);
}

/** Refuses a call on a retained model before anything is sent. */
export function refuseRetainedModel(modelId: string): void {
  if (!isRetainedClaudeModel(modelId)) return;
  throw new ProviderAdapterError(
    "anthropic",
    "invalid-request",
    "The provider keeps what is sent to this model for 30 days, so this server does not use it.",
    { retryable: false, diagnostics: [{ code: "model_retains_content", path: "model" }] },
  );
}
