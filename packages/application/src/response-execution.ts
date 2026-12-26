import type { AgentExecution } from "@draft-loop/orchestrator";
import {
  addBilledUsage,
  type BilledUsage,
  type JsonObject,
  type ModelResponse,
  ProviderAdapterError,
  withBilledUsage,
} from "@draft-loop/providers";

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

/** What a failed call says it was billed, when it says so completely. */
export function billedUsageOf(value: unknown): BilledUsage | undefined {
  const billed = (value as { readonly billed?: unknown } | null)?.billed as
    | Partial<BilledUsage>
    | undefined;
  const usage = billed?.usage;
  if (
    usage === undefined ||
    !Number.isSafeInteger(usage.inputTokens) ||
    !Number.isSafeInteger(usage.outputTokens) ||
    billed?.cost === undefined
  ) {
    return undefined;
  }
  return billed as BilledUsage;
}

/**
 * The error with what earlier calls of the same step billed added to what the failing call billed
 * itself, so the run's record counts every settled call once (#3788). The error keeps its class,
 * category, diagnostics and retry flag; only `billed` changes. A frozen error is returned as is.
 */
export function withEarlierBill(error: unknown, earlier: BilledUsage | undefined): unknown {
  if (earlier === undefined || typeof error !== "object" || error === null) return error;
  if (error instanceof ProviderAdapterError) return withBilledUsage(error, earlier);
  try {
    Object.assign(error, { billed: addBilledUsage(billedUsageOf(error), earlier) });
  } catch {
    // A frozen error cannot carry the bill; the step's own record still has the failing call.
  }
  return error;
}
