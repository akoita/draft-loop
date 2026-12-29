/**
 * Claude models Anthropic serves only with 30-day retention of prompts and answers, on the Claude
 * API and on cloud platforms alike. Redakloop tells people that its model providers do not keep
 * their material (ADR 0011, D5), so a hosted deployment uses one only where it says so itself.
 */
const contentRetainedModelIds: ReadonlySet<string> = new Set(["claude-opus-5-6"]);

/** Whether the provider keeps what is sent to this model. */
export function isContentRetainedModel(modelId: string): boolean {
  return contentRetainedModelIds.has(modelId.trim());
}
