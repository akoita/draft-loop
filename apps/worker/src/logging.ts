import {
  type RunQualityInput,
  reachedQualityState,
  runQuality,
  runUsage,
} from "@draft-loop/application";
import type { RunSnapshot } from "@draft-loop/orchestrator";
import type { RunJob } from "@draft-loop/run-queue";
import { requestFields } from "./request-trace.js";
import type { RunCreditsClosed } from "./run-credit-settlement.js";
import type { QuarantinedRunInput, RunJobOutcome } from "./run-job-handler.js";

/**
 * The worker's logs, as Cloud Logging reads them: one JSON object a line with a `severity` and a
 * `message`. They stay content-free (ADR 0011, D16): ids, states, routes, models, token counts
 * and costs, never candidate text, prompts, findings, file names or error messages, which may
 * quote any of those.
 */
export type Severity = "INFO" | "WARNING" | "ERROR";

export function logLine(
  severity: Severity,
  message: string,
  fields: Record<string, unknown> = {},
): string {
  return JSON.stringify({
    severity,
    message,
    ...requestFields(),
    ...fields,
    ...(severity === "ERROR" ? errorReportFields(message, fields.err) : {}),
  });
}

/**
 * Error Reporting groups a structured line by a `stack_trace` it can parse (#3239). The trace is
 * rebuilt from the error's type, the line's own fixed message and its frames, never from the
 * error's message, which may quote any content. A line with no frames gets nothing.
 */
export function errorReportFields(message: string, err: unknown): Record<string, unknown> {
  if (typeof err !== "object" || err === null) return {};
  const { type, frames } = err as { type?: unknown; frames?: unknown };
  if (!Array.isArray(frames) || frames.length === 0) return {};
  const lines = frames.filter((frame): frame is string => typeof frame === "string");
  if (lines.length === 0) return {};
  const name = typeof type === "string" && /^[A-Za-z][A-Za-z0-9_]*$/u.test(type) ? type : "Error";
  return {
    stack_trace: [`${name}: ${message}`, ...lines.map((frame) => `    ${frame}`)].join("\n"),
  };
}

/** An error's type, code and stack frames; its message is left out. */
export function errorFields(error: unknown): Record<string, unknown> {
  if (typeof error !== "object" || error === null) return { type: typeof error };
  const { name, code, stack } = error as { name?: unknown; code?: unknown; stack?: unknown };
  return {
    type: typeof name === "string" ? name : "Error",
    ...(typeof code === "string" ? { code } : {}),
    frames:
      typeof stack === "string"
        ? stack
            .split("\n")
            .filter((line) => line.startsWith("    at "))
            .map((line) => line.trim())
        : [],
  };
}

/**
 * One line per job, for the log-based metrics: what the job did, the run's state, and the run's
 * usage so far by company, model and route.
 */
export function runOutcomeFields(
  job: RunJob,
  outcome: RunJobOutcome,
  run?: Pick<RunSnapshot, "state" | "executionHistory" | "applicationPlan" | "durationAccounting">,
): Record<string, unknown> {
  const fields = {
    tenantId: job.tenantId,
    workspaceId: job.workspaceId,
    runId: job.runId,
    outcome,
  };
  if (run === undefined) return fields;
  const usage = runUsage(run);
  const activeMs = run.durationAccounting?.activeDurationMs;
  // The run's active time when a draft awaits review, for the run duration objective: time the
  // run waited on the person is not active, so it is left out.
  const elapsed =
    outcome === "advanced" && run.state === "awaiting-approval" && typeof activeMs === "number"
      ? { elapsedMs: Math.round(activeMs) }
      : {};
  return {
    ...fields,
    ...elapsed,
    state: run.state,
    usage: {
      calls: usage.calls,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      estimatedUsd: usage.estimatedUsd,
      unpricedCalls: usage.unpricedCalls,
      lines: usage.lines.map((line) => ({
        company: line.company,
        model: line.model,
        route: line.route,
        calls: line.calls,
        inputTokens: line.inputTokens,
        outputTokens: line.outputTokens,
        estimatedUsd: line.estimatedUsd,
      })),
    },
  };
}

/** The message of the per-run quality line (#3237); log-based metrics read it, so it is a contract. */
export const runQualityMessage = "run quality";

/**
 * The quality line's fields when this job brought the run to a state where its draft waits or
 * stops, or `undefined` when it did not: ids, codes, counts and scores only (ADR 0011, D16).
 */
export function runQualityFields(
  job: RunJob,
  outcome: RunJobOutcome,
  run?: RunQualityInput,
  before?: Pick<RunQualityInput, "state" | "round">,
): Record<string, unknown> | undefined {
  if (outcome !== "advanced" || run === undefined || !reachedQualityState(run, before)) {
    return undefined;
  }
  return {
    tenantId: job.tenantId,
    workspaceId: job.workspaceId,
    runId: job.runId,
    quality: runQuality(run),
  };
}

/**
 * The line for a run paused over quarantined material: the job's ids and, for each piece, its kind,
 * the result id a release names and the closed signal codes. Never the text or a source name.
 */
export function quarantineFields(
  job: RunJob,
  quarantined: readonly QuarantinedRunInput[],
): Record<string, unknown> {
  return {
    tenantId: job.tenantId,
    workspaceId: job.workspaceId,
    runId: job.runId,
    quarantined: quarantined.map(({ kind, resultId, signals }) => ({
      kind,
      ...(resultId === undefined ? {} : { resultId }),
      signals,
    })),
    // The same shape as the API's quarantine lines, for the alert: every result id and signal code.
    screening: {
      tenantId: job.tenantId,
      resultIds: quarantined.flatMap(({ resultId }) => (resultId === undefined ? [] : [resultId])),
      signals: [...new Set(quarantined.flatMap(({ signals }) => signals))].sort(),
    },
  };
}

/**
 * The message of the line written for each run whose credits were settled or refunded. A log-based
 * alert reads it, so the message and the field names of `runCreditsFields` are a stable contract.
 */
export const runCreditsMessage = "run credits settled";

/** The line's fields: ids, numbers and the closed word `settled` or `refunded`; never content. */
export function runCreditsFields(closed: RunCreditsClosed): Record<string, unknown> {
  return {
    organisationId: closed.organisationId,
    runId: closed.runId,
    credits: closed.credits,
    estimateVersion: closed.estimateVersion,
    outcome: closed.outcome,
    estimatedUsd: closed.estimatedUsd,
    continued: closed.continued,
    extraRound: closed.extraRound,
  };
}
