/**
 * Resuming a stopped run on the simple path when it costs nothing (#3622). Resuming carries no
 * run charge, so Redakloop resumes an interrupted run, or retries a failed step once its wait is
 * over, without a tap. Anything that would start a new review, and so spend a credit, still asks;
 * a run the person paused stays paused, because pausing is not an interruption.
 */
import { useEffect, useRef } from "react";

export interface FreeResumeInput {
  readonly runId: string;
  readonly round: number;
  /** The review's own execution status: `interrupted` when a step stopped without finishing. */
  readonly executionStatus: string;
  /** True when the failed step's retry is offered to the person and its wait is over. */
  readonly retryReady: boolean;
  readonly step: string | null;
}

/** The moment to resume for, or null when nothing would resume for free. */
export function freeResumeKey(input: FreeResumeInput): string | null {
  if (input.runId === "pending") return null;
  if (input.executionStatus === "interrupted")
    return `${input.runId}:${input.round}:interrupted:${input.step ?? ""}`;
  if (input.retryReady) return `${input.runId}:${input.round}:retry:${input.step ?? ""}`;
  return null;
}

/** Resumes once per stopped moment, while `enabled`; a failed resume is left to the person. */
export function useResumeWhenFree(
  input: FreeResumeInput,
  enabled: boolean,
  resume: () => void,
): void {
  const done = useRef(new Set<string>());
  const key = enabled ? freeResumeKey(input) : null;
  useEffect(() => {
    if (key === null || done.current.has(key)) return;
    done.current.add(key);
    resume();
  }, [key, resume]);
}
