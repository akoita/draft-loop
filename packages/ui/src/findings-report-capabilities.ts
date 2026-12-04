/**
 * Downloading a run's findings report (#3423), built from the capability port only when the host
 * offers the command. A host without it shows no Download report menu.
 */
import type { BridgeResult, CapabilityPort } from "./bridge.js";
import type { FindingsReportFormat } from "./findings-report-contract.js";

export interface FindingsReportCapabilities {
  /** Saves the run's findings report as a file in the chosen format. */
  readonly download: (
    workspaceId: string,
    runId: string,
    format: FindingsReportFormat,
  ) => Promise<void>;
}

export function createFindingsReportCapabilities(
  port: CapabilityPort,
  unwrap: <Value>(result: BridgeResult<Value>) => Value,
): FindingsReportCapabilities | undefined {
  if (!port.hasCapability("run.findings-report")) return undefined;
  return {
    download: async (workspaceId, runId, format) => {
      unwrap(
        await port.execute({ type: "run.findings-report", input: { workspaceId, runId, format } }),
      );
    },
  };
}
