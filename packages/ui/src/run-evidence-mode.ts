/**
 * The evidence mode a run actually used, as the review screen shows it.
 *
 * Workspace readiness describes what a fresh retrieval would select today; a run that sent its
 * full source recorded a different decision. The host reads that recorded decision per run and
 * sends only modes, counts and the fallback reason across the bridge. Retrieval-mode runs record
 * nothing, so the review keeps its readiness-based display for them.
 */

type EvidenceMode = "retrieval" | "full-source";

export interface RunEvidenceModeView {
  readonly requestedMode: EvidenceMode;
  readonly effectiveMode: EvidenceMode;
  readonly chunkCount: number;
  /** Absent for runs recorded before the source count was kept. */
  readonly sourceCount?: number;
  readonly fallbackReason?: "budget-exceeded" | "cost-cap-exceeded" | "no-eligible-chunks";
}
