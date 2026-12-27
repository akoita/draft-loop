/**
 * How the host reaches each provider company that has a choice of route, so the renderer can say
 * before a run starts whether a call is billed per token or runs on a signed-in session.
 */

export type ProviderRoute = "api-key" | "user-session";

export interface ProviderRoutesView {
  readonly anthropic: ProviderRoute;
  readonly openai: ProviderRoute;
  /** The time limit each provider call has on the session route. */
  readonly sessionCallLimitMs: number;
}
