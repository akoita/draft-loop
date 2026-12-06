import type { AgentExecution } from "@draft-loop/orchestrator";
import type { JsonObject, ModelResponse } from "@draft-loop/providers";

export function responseExecution<T>(
  response: ModelResponse<JsonObject>,
  output: T,
): AgentExecution<T> {
  return {
    output,
    provider: response.provider,
    route: response.route,
    ...(response.routeFallback === undefined ? {} : { routeFallback: response.routeFallback }),
    ...(response.refusalFallback === undefined
      ? {}
      : { refusalFallback: { ...response.refusalFallback } }),
    modelId: response.modelId,
    providerRequestId: response.providerRequestId,
    outputChecksum: response.structuredOutputSha256,
    inputTokens: response.usage.inputTokens,
    outputTokens: response.usage.outputTokens,
    totalTokens: response.usage.totalTokens,
    // Cache reads and writes let a run's record show what its calls read back (#1986).
    ...(response.usage.cachedInputTokens === undefined
      ? {}
      : { cachedInputTokens: response.usage.cachedInputTokens }),
    ...(response.usage.cacheWriteInputTokens === undefined
      ? {}
      : { cacheWriteInputTokens: response.usage.cacheWriteInputTokens }),
    estimatedUsd: response.cost.estimatedUsd,
    completedAt: timestamp(),
  };
}

export const timestamp = (): string => new Date().toISOString();

const sumCounts = (left: number | undefined, right: number | undefined) =>
  left === undefined && right === undefined ? undefined : (left ?? 0) + (right ?? 0);

/** Add another billed call's tokens and cost to an execution, so the record carries every call. */
export function withBilledCall<T>(
  execution: AgentExecution<T>,
  call: Pick<ModelResponse<JsonObject>, "usage" | "cost">,
): AgentExecution<T> {
  const cached = sumCounts(execution.cachedInputTokens, call.usage.cachedInputTokens);
  const written = sumCounts(execution.cacheWriteInputTokens, call.usage.cacheWriteInputTokens);
  return {
    ...execution,
    inputTokens: execution.inputTokens + call.usage.inputTokens,
    outputTokens: execution.outputTokens + call.usage.outputTokens,
    totalTokens: execution.totalTokens + call.usage.totalTokens,
    ...(cached === undefined ? {} : { cachedInputTokens: cached }),
    ...(written === undefined ? {} : { cacheWriteInputTokens: written }),
    estimatedUsd:
      execution.estimatedUsd === null || call.cost.estimatedUsd === null
        ? null
        : execution.estimatedUsd + call.cost.estimatedUsd,
  };
}
