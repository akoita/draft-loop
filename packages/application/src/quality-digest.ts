import type { RunSpanAttributes, RunSpanName, RunSpanStatus } from "@draft-loop/domain/run-span";

import { type DigestCoverLetters, digestCoverLetters } from "./cover-letter-digest.js";
import { type DigestForecast, digestForecast } from "./forecast-digest.js";
import { type DigestLatency, digestLatency } from "./latency-trend.js";
import type { DigestOutcomes } from "./outcome-digest.js";
import { type DigestQuality, digestQuality } from "./quality-trend.js";

export * from "./cover-letter-digest.js";
export * from "./forecast-digest.js";
export * from "./latency-trend.js";
export * from "./outcome-digest.js";
export * from "./quality-trend.js";

/**
 * The daily quality digest (#2916): one day's run spans across every organisation, reduced to
 * counts and run ids for the outer loop's diagnosis (#2914). Spans are content-free by
 * construction, and the digest keeps only codes, model ids, counts and at most a few run ids per
 * pattern, so it may be logged and read by an operator's agent.
 */

/** One stored span, as the sweep reads it. */
export interface QualityDigestSpan {
  readonly runId: string;
  readonly name: RunSpanName;
  readonly status: RunSpanStatus | null;
  readonly attributes: RunSpanAttributes;
  /** Milliseconds from start to end; `null` or absent while the span is open. */
  readonly durationMs?: number | null;
}

export interface QualityDigestAttempts {
  readonly step: string;
  readonly model: string;
  readonly ok: number;
  readonly error: number;
}

export interface QualityDigestFailure {
  readonly step: string;
  readonly model: string;
  readonly errorType: string;
  readonly failureStage: string | null;
  readonly failureReason: string | null;
  readonly count: number;
  /** At most three runs that show the pattern, to read their traces. */
  readonly runIds: readonly string[];
}

export interface QualityDigestCount {
  readonly code: string;
  readonly count: number;
}

export interface QualityDigest {
  /** The UTC day the digest covers, as YYYY-MM-DD. */
  readonly day: string;
  readonly organisations: number;
  /** Synthetic organisations the sweep left out (#3444): the deploy smoke and the directory reviewer. */
  readonly syntheticOrganisations: number;
  readonly runs: number;
  readonly estimatedUsd: number;
  readonly attempts: readonly QualityDigestAttempts[];
  readonly failures: readonly QualityDigestFailure[];
  readonly revisionModes: readonly QualityDigestCount[];
  readonly patchRejections: readonly QualityDigestCount[];
  readonly retrieval: {
    readonly calls: number;
    /** Calls that retrieved nothing. */
    readonly empty: number;
    /** Calls whose chunks all came from one source. */
    readonly singleSource: number;
    readonly medianChunks: number;
  };
  /** Output quality from the day's `evaluate_run` spans (#3240). */
  readonly quality: DigestQuality;
  /** How close the day's cost forecasts came to the runs' real cost (#4138). */
  readonly forecast: DigestForecast;
  /** Step latency from the day's finished spans (#3251). */
  readonly latency: readonly DigestLatency[];
  /** What members did with their drafts that day, per model pair (#3245). */
  readonly outcomes: DigestOutcomes;
  /** How the Cover letter tab's help was used that day (#3282): counts only. */
  readonly coverLetters: DigestCoverLetters;
}

/** The most failure patterns one digest lists, the most frequent first. */
export const maximumDigestFailures = 20;
const sampleRunIds = 3;

const text = (value: unknown, fallback: string): string =>
  typeof value === "string" && value !== "" ? value : fallback;
const number = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

function counted(counts: Map<string, number>): QualityDigestCount[] {
  return [...counts]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

/** Reduces one day's spans to the digest. */
export function buildQualityDigest(input: {
  readonly day: string;
  readonly organisations: number;
  /** Synthetic organisations left out of the spans and outcomes (#3444); none when omitted. */
  readonly syntheticOrganisations?: number;
  readonly spans: readonly QualityDigestSpan[];
  /** The day's member outcomes; none when the sweep read none. */
  readonly outcomes?: DigestOutcomes;
  /** The day's cover letter counts; none when the sweep read none. */
  readonly coverLetters?: DigestCoverLetters;
}): QualityDigest {
  const runs = new Set<string>();
  const attempts = new Map<string, { step: string; model: string; ok: number; error: number }>();
  const failures = new Map<
    string,
    Omit<QualityDigestFailure, "runIds" | "count"> & { count: number; runIds: Set<string> }
  >();
  const modes = new Map<string, number>();
  const rejections = new Map<string, number>();
  const chunkCounts: number[] = [];
  let empty = 0;
  let singleSource = 0;
  let estimatedUsd = 0;

  for (const span of input.spans) {
    runs.add(span.runId);
    const a = span.attributes;
    if (span.name === "retrieve_evidence" && span.status === "ok") {
      const chunks = number(a["draftloop.retrieved_chunks"]) ?? 0;
      chunkCounts.push(chunks);
      if (chunks === 0) empty += 1;
      else if (number(a["draftloop.retrieved_sources"]) === 1) singleSource += 1;
      continue;
    }
    if (span.name !== "invoke_agent" || span.status === null) continue;
    const step = text(a["draftloop.step"], "unknown");
    const model = text(a["gen_ai.request.model"], "unknown");
    estimatedUsd += number(a["draftloop.estimated_usd"]) ?? 0;
    const attemptKey = `${step}\u0000${model}`;
    const attempt = attempts.get(attemptKey) ?? { step, model, ok: 0, error: 0 };
    attempt[span.status] += 1;
    attempts.set(attemptKey, attempt);

    const mode = a["draftloop.revision.mode"];
    if (typeof mode === "string") modes.set(mode, (modes.get(mode) ?? 0) + 1);
    const rejection = a["draftloop.revision.patch_rejection"];
    if (typeof rejection === "string") {
      rejections.set(rejection, (rejections.get(rejection) ?? 0) + 1);
    }

    if (span.status !== "error") continue;
    // A failed call of the plan step is its own pattern, apart from the draft step it runs in.
    const planCall = a["draftloop.plan_call"];
    const failedStep = typeof planCall === "string" ? `plan-${planCall}` : step;
    const errorType = text(a["error.type"], "unknown");
    const failureStage =
      typeof a["draftloop.failure_stage"] === "string" ? a["draftloop.failure_stage"] : null;
    const failureReason =
      typeof a["draftloop.failure_reason"] === "string" ? a["draftloop.failure_reason"] : null;
    const key = [failedStep, model, errorType, failureStage ?? "", failureReason ?? ""].join(
      "\u0000",
    );
    const failure = failures.get(key) ?? {
      step: failedStep,
      model,
      errorType,
      failureStage,
      failureReason,
      count: 0,
      runIds: new Set<string>(),
    };
    failure.count += 1;
    if (failure.runIds.size < sampleRunIds) failure.runIds.add(span.runId);
    failures.set(key, failure);
  }

  return {
    day: input.day,
    organisations: input.organisations,
    syntheticOrganisations: input.syntheticOrganisations ?? 0,
    runs: runs.size,
    estimatedUsd: Math.round(estimatedUsd * 10_000) / 10_000,
    attempts: [...attempts.values()].sort(
      (a, b) => a.step.localeCompare(b.step) || a.model.localeCompare(b.model),
    ),
    failures: [...failures.values()]
      .sort((a, b) => b.count - a.count || a.step.localeCompare(b.step))
      .slice(0, maximumDigestFailures)
      .map((failure) => ({ ...failure, runIds: [...failure.runIds] })),
    revisionModes: counted(modes),
    patchRejections: counted(rejections),
    retrieval: {
      calls: chunkCounts.length,
      empty,
      singleSource,
      medianChunks: median(chunkCounts),
    },
    quality: digestQuality(input.spans),
    forecast: digestForecast(input.spans),
    latency: digestLatency(input.spans),
    outcomes: input.outcomes ?? { feedbackNotes: 0, pairs: [] },
    coverLetters: input.coverLetters ?? digestCoverLetters({ organisations: [], checks: 0 }),
  };
}
