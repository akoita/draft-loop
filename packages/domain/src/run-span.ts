/**
 * What a run span may carry (#1102, #1103). A span records that a step of a run happened, how long
 * it took and what it cost; it never holds candidate material, a prompt or model output. The names
 * below are the whole vocabulary: the tracing port drops anything else, and the span store refuses
 * it.
 */

/**
 * `evaluate_run` records the critic's verdict when a run reaches review or stops (#3237, #3240):
 * the online evaluation, as scores and codes only. `call_model` times one model call of a step and
 * `run_phase` one stretch of local work, each named by `draftloop.phase` (#4128). The
 * `draftloop.forecast.*` numbers are the run's cost forecast, in dollars (#4138).
 */
export const runSpanNames = [
  "invoke_workflow",
  "invoke_agent",
  "retrieve_evidence",
  "evaluate_run",
  "call_model",
  "run_phase",
] as const;
export type RunSpanName = (typeof runSpanNames)[number];

/** The only attribute names a run span may carry. */
export const runSpanAttributeNames = [
  "gen_ai.operation.name",
  "gen_ai.provider.name",
  "gen_ai.request.model",
  "gen_ai.usage.input_tokens",
  "gen_ai.usage.output_tokens",
  "gen_ai.usage.cache_read.input_tokens",
  "gen_ai.usage.cache_creation.input_tokens",
  "error.type",
  "draftloop.run.id",
  "draftloop.request.id",
  "draftloop.round",
  "draftloop.step",
  "draftloop.attempt",
  "draftloop.estimated_usd",
  "draftloop.failure_stage",
  "draftloop.failure_reason",
  "draftloop.plan_call",
  "draftloop.phase",
  "draftloop.forecast.version",
  "draftloop.forecast.first_draft_usd",
  "draftloop.forecast.later_round_usd",
  "draftloop.retrieved_chunks",
  "draftloop.retrieved_sources",
  "draftloop.revision.mode",
  "draftloop.revision.patch_rejection",
  "draftloop.revision.dropped_edits",
  "draftloop.quality.state",
  "draftloop.quality.ready",
  "draftloop.quality.stop_reason",
  "draftloop.quality.readiness",
  "draftloop.quality.uncovered",
  "draftloop.quality.error_findings",
  "draftloop.quality.author_model",
] as const;
export type RunSpanAttributeName = (typeof runSpanAttributeNames)[number];

export type RunSpanAttributeValue = string | number | boolean;
export type RunSpanAttributes = Partial<Record<RunSpanAttributeName, RunSpanAttributeValue>>;

export type RunSpanStatus = "ok" | "error";

/** Identifiers are short and plain: a longer or free-text value is not an identifier. */
const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,159}$/u;
const attributeNames: ReadonlySet<string> = new Set(runSpanAttributeNames);
const spanNames: ReadonlySet<string> = new Set(runSpanNames);

export function isRunSpanName(name: unknown): name is RunSpanName {
  return typeof name === "string" && spanNames.has(name);
}

export function isRunSpanAttributeName(name: string): name is RunSpanAttributeName {
  return attributeNames.has(name);
}

/** A finite number, a boolean or a short identifier: nothing that could hold content. */
export function isContentFreeSpanValue(value: unknown): value is RunSpanAttributeValue {
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "boolean") return true;
  return typeof value === "string" && identifierPattern.test(value);
}
