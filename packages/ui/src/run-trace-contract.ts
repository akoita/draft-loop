/**
 * Bridge contract for a run's trace (#2693): the content-free spans the server recorded while it
 * executed the run. A span crosses the bridge with its timing, status and a closed set of
 * attributes (numbers, booleans and short identifiers), never a prompt, a draft or candidate
 * material. Hosts that record no trace leave the capability out, and Run details then shows no
 * steps.
 */

import type { RunSpanAttributes, RunSpanName, RunSpanStatus } from "@draft-loop/domain/run-span";

export interface RunTraceSpanView {
  readonly spanId: string;
  /** The span this one ran inside; null for a root. */
  readonly parentSpanId: string | null;
  readonly name: RunSpanName;
  readonly startedAt: string;
  /** Null when the step never finished. */
  readonly endedAt: string | null;
  readonly status: RunSpanStatus | null;
  readonly attributes: RunSpanAttributes;
}

export interface RunTraceInput {
  readonly workspaceId: string;
  readonly runId: string;
}

export interface RunTraceResult {
  readonly workspaceId: string;
  readonly runId: string;
  /** In start order. */
  readonly spans: readonly RunTraceSpanView[];
}
