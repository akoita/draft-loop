/**
 * Reading a run's trace. A host without it gets no Steps section in Run details.
 */
import type { RunTraceSpanView } from "./run-trace-contract.js";

export interface RunTraceCapabilities {
  /** The run's spans in start order; empty for a run that recorded none. */
  readonly getRunTrace: (
    workspaceId: string,
    runId: string,
  ) => Promise<readonly RunTraceSpanView[]>;
}
