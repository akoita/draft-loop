/**
 * Bridge contract for a career profile derivation's estimate (#3183): what an update would send
 * and roughly cost, before the person starts it. It crosses the bridge as counts and a price range
 * only, never source names, text or paths.
 */

export interface ProfileDerivationEstimateInput {
  readonly workspaceId: string;
  readonly profileId: string;
  readonly fullExtraction?: true;
}

export interface ProfileDerivationEstimateResult {
  readonly reusedSourceCount: number;
  readonly extractedSourceCount: number;
  readonly extractedCharacters: number;
  readonly calls: number;
  /** In US dollars; null when the extraction model has no price. */
  readonly estimatedUsd: { readonly low: number; readonly high: number } | null;
}
