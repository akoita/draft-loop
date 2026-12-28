/**
 * Downloading a run's findings report (#3423).
 */
import type { FindingsReportFormat } from "./findings-report-contract.js";
import type { TakenOutResult } from "./taken-out-contract.js";

export interface FindingsReportCapabilities {
  /** Saves the run's findings report as a file in the chosen format. */
  readonly download: (
    workspaceId: string,
    runId: string,
    format: FindingsReportFormat,
  ) => Promise<void>;
  /** Reads what the simple path took out of the CV (#3620). */
  readonly takenOut: (workspaceId: string, runId: string) => Promise<TakenOutResult>;
}
