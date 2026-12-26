import type { RunSpanAttributes, RunSpanStatus } from "@draft-loop/domain/run-span";
import { contentFreeSpanAttributes, type RunSpan, type RunTracer } from "@draft-loop/orchestrator";
import type { ModelRequest, ModelResponse } from "@draft-loop/providers";
import { runModelWait } from "./run-model-wait.js";

/*
 * What a run's time goes to inside a step (#4128). A step's own span covers planning, plan review,
 * drafting and follow-ups together, so each model call gets a `call_model` span named by its
 * output, and each stretch of local work worth knowing gets a `run_phase` span. Both are content
 * free: a name, a model, token counts and a duration.
 */

/** The local work a run times on its own. */
export type RunPhase = "coverage-candidates" | "requirement-evidence-map";

interface CallAdapter<Input extends ModelRequest["input"], Output extends ModelResponse["output"]> {
  readonly execute: (request: ModelRequest<Input>) => Promise<ModelResponse<Output>>;
}

/** A run's tracer that also times its model calls and its local phases. */
export interface RunPhaseTracer extends RunTracer {
  /** The adapter with a span around each call; requests, answers and errors pass unchanged. */
  readonly traceCalls: <
    Input extends ModelRequest["input"],
    Output extends ModelResponse["output"],
  >(
    adapter: CallAdapter<Input, Output>,
    company: string,
    modelId: string,
  ) => CallAdapter<Input, Output>;
  readonly tracePhase: <Result>(phase: RunPhase, work: () => Promise<Result>) => Promise<Result>;
}

/** The error's code when it has one; the span filter drops anything that is not an identifier. */
function errorType(error: unknown): RunSpanAttributes {
  const code = (error as { readonly code?: unknown } | null | undefined)?.code;
  return contentFreeSpanAttributes({
    "error.type": typeof code === "string" ? code : "unknown",
  });
}

/**
 * Adds call and phase spans to a run's tracer. A run executes one step at a time, so the step
 * attempt that is open when a call or phase starts is its parent; with none open, the span stands
 * on its own.
 */
export function runPhaseTracer(tracer: RunTracer): RunPhaseTracer {
  let openAttempt: RunSpan | undefined;
  // The wrapped tracer knows its own spans as parents, so an attempt's wrapper maps back to it.
  const originals = new WeakMap<RunSpan, RunSpan>();

  const timed = async <Result>(
    name: "call_model" | "run_phase",
    attributes: RunSpanAttributes,
    work: () => Promise<Result>,
    resultAttributes: (result: Result) => RunSpanAttributes = () => ({}),
  ): Promise<Result> => {
    const span = tracer.startSpan(name, attributes, openAttempt);
    try {
      const result = await work();
      span.setAttributes(resultAttributes(result));
      span.end("ok");
      return result;
    } catch (error) {
      span.setAttributes(errorType(error));
      span.end("error");
      throw error;
    }
  };

  return {
    startSpan: (name, attributes, parent) => {
      const known = parent === undefined ? undefined : (originals.get(parent) ?? parent);
      const span = tracer.startSpan(name, attributes, known);
      if (name !== "invoke_agent") return span;
      openAttempt = span;
      const attempt: RunSpan = {
        setAttributes: (more) => span.setAttributes(more),
        end: (status: RunSpanStatus) => {
          if (openAttempt === span) openAttempt = undefined;
          span.end(status);
        },
      };
      originals.set(attempt, span);
      return attempt;
    },
    traceCalls: (adapter, company, modelId) => ({
      execute: (request) =>
        timed(
          "call_model",
          contentFreeSpanAttributes({
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": company,
            "gen_ai.request.model": modelId,
            "draftloop.phase": request.outputName,
          }),
          () => runModelWait(tracer).during(() => adapter.execute(request)),
          ({ usage }) =>
            contentFreeSpanAttributes({
              "gen_ai.usage.input_tokens": usage.inputTokens,
              "gen_ai.usage.output_tokens": usage.outputTokens,
              "gen_ai.usage.cache_read.input_tokens": usage.cachedInputTokens,
              "gen_ai.usage.cache_creation.input_tokens": usage.cacheWriteInputTokens,
            }),
        ),
    }),
    tracePhase: (phase, work) => timed("run_phase", { "draftloop.phase": phase }, work),
  };
}
