import { createHash } from "node:crypto";
import type { MessageCreateParamsNonStreaming } from "@anthropic-ai/sdk/resources/messages/messages.js";
import type { AgentRole, ModelCompany, ModelSelection } from "@draft-loop/domain";
import type { ResponseCreateParamsNonStreaming } from "openai/resources/responses/responses.js";
import {
  anthropicBillingLimitDiagnosticCode,
  classifyAnthropicBillingError,
} from "./anthropic-billing-error.js";
import {
  type CacheKeepAlive,
  keepCacheAlive,
  noCacheKeepAlive,
} from "./anthropic-cache-keep-alive.js";
import { normalizeAnthropicOutputSchema } from "./anthropic-output-schema.js";
import {
  anthropicCacheLifetime,
  anthropicPromptLayout,
  anthropicSharedOutput,
} from "./anthropic-prompt-cache.js";
import {
  type AnthropicRefusal,
  type AnthropicRefusalFallback,
  anthropicRefusal,
  fallbackCreditBeta,
  type RefusalFallbackRecord,
  refusalDiagnostics,
  refusalFallbackParameters,
} from "./anthropic-refusal-fallback.js";
import { anthropicUsage } from "./anthropic-usage.js";
import { addBilledUsage } from "./billed-usage.js";
import { openAIPromptLayout } from "./openai-prompt-cache.js";
import { accountOpenAIUsage } from "./openai-usage.js";
import { type CallEffort, resolveProfileRuntimeControls } from "./profile-runtime-controls.js";
import {
  isProviderRateLimit,
  type ProviderRateLimit,
  providerErrorIdentity,
  safeProviderErrorToken,
  safeRetryAfterSeconds,
} from "./provider-error-identity.js";
import type { AnthropicRoute, ProviderRoute, RouteFallback } from "./provider-route.js";

export * from "./anthropic-billing-error.js";
export * from "./anthropic-refusal-fallback.js";
export * from "./author-model-preflight.js";
export * from "./provider-error-identity.js";
export * from "./provider-route.js";
export * from "./user-session.js";

export type ProviderId = ModelCompany;
export type { AgentRole, ModelSelection };

/**
 * Whether two selections are served by different provider companies.
 *
 * This is a data-exposure question — who receives candidate material — and it
 * is deliberately not the independent-review check. Independence is decided by
 * model lineage in `@draft-loop/domain`'s `hasIndependentReview`; comparing
 * companies both refuses two models from one company and accepts two vendors
 * serving one set of weights. Do not reuse this as an independence gate.
 */
export function usesDifferentProviders(author: ModelSelection, critic: ModelSelection): boolean {
  return author.company.trim() !== critic.company.trim();
}

export type JsonPrimitive = boolean | null | number | string;
export type JsonValue = JsonPrimitive | JsonObject | readonly JsonValue[];
export type JsonObject = { readonly [key: string]: JsonValue };
export type JsonSchema = JsonObject;

export interface DataExposurePolicy {
  /** Explicit user approval for transmitting this request to a model provider. */
  readonly allowTransmission: boolean;
  /** The provider companies approved for this request. */
  readonly allowedCompanies: readonly ProviderId[];
  /** Whether the request contains candidate or other sensitive material. */
  readonly sensitiveData: boolean;
  /** Explicit acknowledgement for sending sensitive material to a provider. */
  readonly sensitiveDataAcknowledged: boolean;
  /** A requested retention preference; provider retention is never assumed. */
  readonly requestedRetention?: "ephemeral-request" | "provider-default";
}

export interface RetryOptions {
  readonly maxRetries?: number;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
}

export interface StreamingProgressEvent {
  readonly stage: "started" | "streaming" | "completed";
  readonly elapsedMs: number;
  readonly tokensObserved?: number;
}

export type StreamingProgressCallback = (event: StreamingProgressEvent) => void;

/**
 * How a request splits into the part every call of a run repeats and the part only this call
 * carries, for a provider with an explicit prompt cache. Others ignore it.
 */
export interface PromptCacheLayout {
  /** The system instructions every call of the run repeats. */
  readonly systemPrompt: string;
  /** The instructions only this call carries; with `systemPrompt`, the request's whole prompt. */
  readonly callInstructions: string;
  /** How many leading members of the object `input` every call of the run repeats. */
  readonly stableInputMembers: number;
  /**
   * Every output the calls sharing this prefix ask for, by output name. A provider whose prompt
   * cache keys on the output format sends them all as one format, so those calls keep sharing
   * the cached prefix while each still returns its own output.
   */
  readonly outputSchemas?: Readonly<Record<string, JsonSchema>>;
  /**
   * How long the cached prefix lives after each request that writes or reads it; one hour when
   * unset. A run's author calls land within minutes of each other, so the author declares five
   * minutes (written at 1.25x the input rate instead of 2x) and the adapter keeps the prefix
   * alive while a long call runs (#2043). The critic keeps the hour.
   */
  readonly lifetime?: PromptCacheLifetime;
}

/** The prompt-cache lifetimes Claude offers. */
export type PromptCacheLifetime = "5m" | "1h";

export interface ModelRequest<Input extends JsonValue = JsonValue> {
  readonly contextSnapshotId: string;
  readonly model: ModelSelection;
  readonly systemPrompt: string;
  readonly input: Input;
  readonly promptCache?: PromptCacheLayout;
  readonly outputSchema: JsonSchema;
  readonly outputName: string;
  /** Maximum output tokens for each provider generation; SDK usage may accumulate across steps. */
  readonly maxOutputTokens?: number;
  /**
   * The least effort this call needs, for a call that weighs more than its role's others. It raises
   * the profile's effort, never lowers it, and lets `maxOutputTokens` pass the profile's budget up
   * to the model's limit. A model without a profile ignores it.
   */
  readonly minimumEffort?: CallEffort;
  readonly dataPolicy: DataExposurePolicy;
  readonly onProgress?: StreamingProgressCallback;
  readonly signal?: AbortSignal;
}

const defaultMaxOutputTokens = 4096;
/**
 * The largest output budget any supported model accepts. A profile's own budget stays within its
 * model's known limit, and every Claude client streams, so a long draft hits no request timeout.
 */
const maximumMaxOutputTokens = 128_000;

function resolveMaxOutputTokens(provider: ProviderId, value: number | undefined): number {
  const resolved = value ?? defaultMaxOutputTokens;
  if (!Number.isSafeInteger(resolved) || resolved < 1 || resolved > maximumMaxOutputTokens) {
    throw new ProviderAdapterError(
      provider,
      "invalid-request",
      "The output-token budget is invalid.",
      {
        retryable: false,
        diagnostics: [{ code: "invalid_output_token_budget", path: "maxOutputTokens" }],
      },
    );
  }
  return resolved;
}

export interface ModelCost {
  readonly estimatedUsd: number | null;
}

export interface ModelUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
  readonly cachedInputTokens?: number;
  readonly cacheWriteInputTokens?: number;
  readonly reasoningOutputTokens?: number;
}

/** What the provider billed for calls whose response was rejected, so a run's cost still counts it. */
export interface BilledUsage {
  readonly usage: ModelUsage;
  readonly cost: ModelCost;
}

export interface ModelResponse<Output extends JsonValue = JsonValue> {
  readonly output: Output;
  readonly contextSnapshotId: string;
  readonly provider: ProviderId;
  readonly company: ProviderId;
  /** The endpoint that served the call; run history records it with the model identity. */
  readonly route: ProviderRoute;
  /** Present when the call fell back from its primary route; `route` is then the fallback. */
  readonly routeFallback?: RouteFallback;
  /** Present when Claude refused and the fallback model answered; `modelId` is then the fallback. */
  readonly refusalFallback?: RefusalFallbackRecord;
  readonly modelId: string;
  readonly providerRequestId: string | null;
  readonly structuredOutputSha256: string;
  readonly usage: ModelUsage;
  readonly cost: ModelCost;
}

export interface ModelPricing {
  readonly inputUsdPerMillionTokens: number;
  readonly outputUsdPerMillionTokens: number;
  readonly cachedInputUsdPerMillionTokens?: number;
  readonly cacheWriteInputUsdPerMillionTokens?: number;
  /** The last prompt size these rates cover; a larger prompt has no estimate. */
  readonly maxInputTokens?: number;
}

export type ProviderErrorCode =
  | "authentication"
  | "permission"
  | "rate-limit"
  | "quota-exhausted"
  | "usage-limit"
  | "timeout"
  | "cancelled"
  | "transient"
  | "invalid-request"
  | "invalid-response"
  | "policy"
  | "unknown";

export const providerFailureStages = [
  "transport-parsing",
  "response-schema-validation",
  "artifact-schema-validation",
  "factual-invariant-rejection",
  "output-token-budget-exceeded",
] as const;

export type ProviderFailureStage = (typeof providerFailureStages)[number];

export interface ProviderErrorMetadata {
  readonly status?: number;
  readonly requestId?: string;
  readonly retryAfterMs?: number;
  readonly usageLimitResetsAt?: string;
  readonly failureStage?: ProviderFailureStage;
  readonly diagnostics?: readonly ProviderValidationDiagnostic[];
  /** Exact, content-free issue counts per diagnostic code across the whole rejection. */
  readonly diagnosticCounts?: readonly ProviderDiagnosticCount[];
  /** The usage of billed responses this failure rejected, including earlier retried attempts. */
  readonly billed?: BilledUsage;
}

export interface ProviderValidationDiagnostic {
  readonly code: string;
  readonly path: string;
}

/** Number of issues with one diagnostic code; the code is a value, never a key. */
export interface ProviderDiagnosticCount {
  readonly code: string;
  readonly count: number;
}

export class ProviderAdapterError extends Error {
  readonly code: ProviderErrorCode;
  readonly provider: ProviderId;
  readonly retryable: boolean;
  readonly status: number | null;
  readonly requestId: string | null;
  readonly retryAfterMs: number | null;
  /** ISO time a subscription usage limit resets, when the CLI reported a valid one. */
  readonly usageLimitResetsAt: string | null;
  readonly failureStage: ProviderFailureStage | null;
  readonly diagnostics: readonly ProviderValidationDiagnostic[];
  readonly diagnosticCounts: readonly ProviderDiagnosticCount[];
  /** The endpoint the failed call went to, when the adapter that made it names one. */
  readonly route: ProviderRoute | null;
  /** The provider's own error `type` and `code`, each only when it is a short safe token. */
  readonly providerErrorType: string | null;
  readonly providerErrorCode: string | null;
  /** On a 429, the limit the provider reported as used up. */
  readonly rateLimit: ProviderRateLimit | null;
  /** The provider's Retry-After in whole seconds, uncapped, unlike `retryAfterMs`. */
  readonly retryAfterSeconds: number | null;
  /** What the provider billed for the rejected responses, when it answered at all (#1967). */
  readonly billed: BilledUsage | null;
  readonly metadata: ProviderErrorMetadata;

  constructor(
    provider: ProviderId,
    code: ProviderErrorCode,
    message: string,
    options: {
      readonly retryable?: boolean;
      readonly status?: number;
      readonly requestId?: string;
      readonly retryAfterMs?: number;
      readonly usageLimitResetsAt?: string;
      readonly failureStage?: ProviderFailureStage;
      readonly diagnostics?: readonly ProviderValidationDiagnostic[];
      readonly diagnosticCounts?: readonly ProviderDiagnosticCount[];
      readonly route?: ProviderRoute;
      readonly providerErrorType?: string;
      readonly providerErrorCode?: string;
      readonly rateLimit?: ProviderRateLimit;
      readonly retryAfterSeconds?: number;
      readonly billed?: BilledUsage;
    } = {},
  ) {
    super(message);
    this.name = "ProviderAdapterError";
    this.code = code;
    this.provider = provider;
    this.retryable = options.retryable ?? isRetryable(code);
    this.status = options.status ?? null;
    this.requestId = options.requestId ?? null;
    this.retryAfterMs = sanitizeRetryAfterMs(options.retryAfterMs) ?? null;
    this.usageLimitResetsAt = options.usageLimitResetsAt ?? null;
    this.failureStage = options.failureStage ?? null;
    this.diagnostics = options.diagnostics ?? [];
    this.diagnosticCounts = options.diagnosticCounts ?? Object.freeze([]);
    this.route = options.route ?? null;
    this.providerErrorType = safeProviderErrorToken(options.providerErrorType) ?? null;
    this.providerErrorCode = safeProviderErrorToken(options.providerErrorCode) ?? null;
    this.rateLimit = isProviderRateLimit(options.rateLimit) ? options.rateLimit : null;
    this.retryAfterSeconds = safeRetryAfterSeconds(options.retryAfterSeconds) ?? null;
    this.billed = options.billed ?? null;
    this.metadata = {
      ...(options.status === undefined ? {} : { status: options.status }),
      ...(options.requestId === undefined ? {} : { requestId: options.requestId }),
      ...(this.retryAfterMs === null ? {} : { retryAfterMs: this.retryAfterMs }),
      ...(this.usageLimitResetsAt === null ? {} : { usageLimitResetsAt: this.usageLimitResetsAt }),
      ...(this.failureStage === null ? {} : { failureStage: this.failureStage }),
      ...(options.diagnostics === undefined ? {} : { diagnostics: options.diagnostics }),
      ...(options.diagnosticCounts === undefined
        ? {}
        : { diagnosticCounts: options.diagnosticCounts }),
      ...(options.billed === undefined ? {} : { billed: options.billed }),
    };
  }
}

function isRetryable(code: ProviderErrorCode): boolean {
  return code === "rate-limit" || code === "timeout" || code === "transient";
}

const maxRetryAfterMs = 60_000;

function sanitizeRetryAfterMs(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  return Math.min(maxRetryAfterMs, Math.round(value));
}

export function assertDataExposureAllowed(provider: ProviderId, policy: DataExposurePolicy): void {
  if (!policy.allowTransmission) {
    throw new ProviderAdapterError(
      provider,
      "policy",
      "Provider transmission is not approved for this request.",
      { retryable: false },
    );
  }

  if (!policy.allowedCompanies.some((company) => company.trim() === provider.trim())) {
    throw new ProviderAdapterError(
      provider,
      "policy",
      "The provider is not allowlisted for this request.",
      { retryable: false },
    );
  }

  if (policy.sensitiveData && !policy.sensitiveDataAcknowledged) {
    throw new ProviderAdapterError(
      provider,
      "policy",
      "Sensitive data transmission requires explicit user acknowledgement.",
      { retryable: false },
    );
  }
}

interface ProviderErrorLike {
  readonly status?: unknown;
  readonly statusCode?: unknown;
  readonly code?: unknown;
  readonly type?: unknown;
  readonly name?: unknown;
  readonly message?: unknown;
  readonly requestID?: unknown;
  readonly request_id?: unknown;
  readonly _request_id?: unknown;
  readonly headers?: unknown;
  readonly error?: unknown;
}

function errorLike(value: unknown): ProviderErrorLike {
  return typeof value === "object" && value !== null ? (value as ProviderErrorLike) : {};
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function headerValue(headers: unknown, name: string): string | undefined {
  if (typeof headers !== "object" || headers === null) return undefined;
  const candidate = headers as {
    readonly get?: (headerName: string) => unknown;
    readonly [key: string]: unknown;
  };
  if (typeof candidate.get === "function") {
    try {
      const value = candidate.get(name);
      if (typeof value === "string") return value;
    } catch {
      return undefined;
    }
  }
  for (const [key, value] of Object.entries(candidate)) {
    if (key.toLowerCase() !== name.toLowerCase()) continue;
    return typeof value === "string" || typeof value === "number" ? String(value) : undefined;
  }
  return undefined;
}

function parseRetryAfterMs(details: ProviderErrorLike): number | undefined {
  const retryAfterMs = headerValue(details.headers, "retry-after-ms");
  if (retryAfterMs !== undefined) {
    const numeric = Number(retryAfterMs.trim());
    const sanitized = sanitizeRetryAfterMs(numeric);
    if (sanitized !== undefined) return sanitized;
  }

  const retryAfter = headerValue(details.headers, "retry-after");
  if (retryAfter === undefined) return undefined;
  const numeric = Number(retryAfter.trim());
  if (Number.isFinite(numeric) && numeric >= 0) {
    return sanitizeRetryAfterMs(numeric * 1_000);
  }
  const timestamp = Date.parse(retryAfter);
  if (!Number.isFinite(timestamp)) return undefined;
  return sanitizeRetryAfterMs(timestamp - Date.now());
}

/** The same error with some of its options replaced, keeping its stack. */
function rebuildProviderError(
  error: ProviderAdapterError,
  overrides: { readonly route?: ProviderRoute; readonly billed?: BilledUsage },
): ProviderAdapterError {
  const rebuilt = new ProviderAdapterError(error.provider, error.code, error.message, {
    ...error.metadata,
    retryable: error.retryable,
    ...(error.route === null ? {} : { route: error.route }),
    ...(error.providerErrorType === null ? {} : { providerErrorType: error.providerErrorType }),
    ...(error.providerErrorCode === null ? {} : { providerErrorCode: error.providerErrorCode }),
    ...(error.rateLimit === null ? {} : { rateLimit: error.rateLimit }),
    ...(error.retryAfterSeconds === null ? {} : { retryAfterSeconds: error.retryAfterSeconds }),
    ...overrides,
  });
  if (error.stack !== undefined) rebuilt.stack = error.stack;
  return rebuilt;
}

/** The same error, naming the route its call went to unless it already names one. */
function withProviderRoute(
  error: ProviderAdapterError,
  route: ProviderRoute,
): ProviderAdapterError {
  return error.route !== null ? error : rebuildProviderError(error, { route });
}

/**
 * The same error carrying what the provider billed for the responses it rejected, added to any
 * billed usage it already carries. A failure before any response returns the error unchanged.
 */
export function withBilledUsage(
  error: ProviderAdapterError,
  billed: BilledUsage | undefined,
): ProviderAdapterError {
  if (billed === undefined) return error;
  return rebuildProviderError(error, { billed: addBilledUsage(error.billed ?? undefined, billed) });
}

/**
 * A provider failure as a content-free `ProviderAdapterError`. An adapter passes its `route`, so
 * the run's failure names the endpoint the call went to (#1568).
 */
export function normalizeProviderError(
  provider: ProviderId,
  error: unknown,
  route?: ProviderRoute,
): ProviderAdapterError {
  if (error instanceof ProviderAdapterError) {
    return route === undefined ? error : withProviderRoute(error, route);
  }

  const details = errorLike(error);
  const nested = errorLike(details.error);
  const status = finiteNumber(details.status ?? details.statusCode);
  const requestId =
    nonEmptyString(details.requestID) ??
    nonEmptyString(details.request_id) ??
    nonEmptyString(details._request_id);
  // The error `type` too: OpenAI can name a spent credit only as `type: "insufficient_quota"`.
  const combined = [
    details.code,
    details.type,
    details.name,
    details.message,
    nested.code,
    nested.type,
    nested.name,
    nested.message,
    nested.error,
  ]
    .map(nonEmptyString)
    .filter((value): value is string => value !== undefined)
    .join(" ")
    .toLowerCase();
  const anthropicBillingDiagnostic =
    provider === "anthropic" ? classifyAnthropicBillingError(error) : null;

  let code: ProviderErrorCode = "unknown";
  if (
    combined.includes("aborterror") ||
    combined.includes("abort_err") ||
    combined.includes("err_canceled") ||
    combined.includes("cancelled") ||
    combined.includes("canceled") ||
    combined.includes("aborted")
  ) {
    code = "cancelled";
  } else if (
    provider === "openai" &&
    (combined.includes("insufficient_quota") ||
      combined.includes("insufficient quota") ||
      combined.includes("quota exceeded") ||
      combined.includes("quota exhausted") ||
      combined.includes("quota_exhausted") ||
      combined.includes("exceeded your current quota"))
  ) {
    code = "quota-exhausted";
  } else if (
    provider === "anthropic" &&
    anthropicBillingDiagnostic === anthropicBillingLimitDiagnosticCode
  ) {
    code = "quota-exhausted";
  } else if (
    status === 401 ||
    combined.includes("authentication") ||
    combined.includes("unauthorized")
  ) {
    code = "authentication";
  } else if (status === 403 || combined.includes("permission") || combined.includes("forbidden")) {
    code = "permission";
  } else if (
    status === 429 ||
    combined.includes("rate limit") ||
    combined.includes("rate_limit") ||
    combined.includes("too many requests")
  ) {
    code = "rate-limit";
  } else if (status === 408 || combined.includes("timeout") || combined.includes("timed out")) {
    code = "timeout";
  } else if (status !== undefined && status >= 500) {
    code = "transient";
  } else if (status === 400 || status === 422 || combined.includes("invalid request")) {
    code = "invalid-request";
  }

  const message =
    code === "unknown" ? "The provider request failed." : `The provider request failed (${code}).`;
  const retryAfterMs = parseRetryAfterMs(details);
  const diagnostics =
    provider === "anthropic" &&
    code === "quota-exhausted" &&
    anthropicBillingDiagnostic === anthropicBillingLimitDiagnosticCode
      ? [{ code: anthropicBillingLimitDiagnosticCode, path: "error" }]
      : undefined;
  return new ProviderAdapterError(provider, code, message, {
    ...(diagnostics === undefined ? {} : { retryable: false, diagnostics }),
    ...(status === undefined ? {} : { status }),
    ...(requestId === undefined ? {} : { requestId }),
    ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    ...(route === undefined ? {} : { route }),
    ...providerErrorIdentity(error),
  });
}

function serializeJson(value: JsonValue): string {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    throw new ProviderAdapterError(
      "unknown",
      "invalid-request",
      "The request input is not JSON serializable.",
    );
  }
  return serialized;
}

function hashStructuredOutput(value: JsonValue): string {
  return createHash("sha256").update(serializeJson(value), "utf8").digest("hex");
}

function parseJson<Output extends JsonValue>(
  provider: ProviderId,
  text: unknown,
  outputPath = "output",
): Output {
  if (typeof text !== "string" || text.trim() === "") {
    throw new ProviderAdapterError(
      provider,
      "invalid-response",
      "The provider returned no structured output.",
      {
        retryable: false,
        failureStage: "transport-parsing",
        diagnostics: [{ code: "missing_output", path: outputPath }],
      },
    );
  }

  try {
    return JSON.parse(text) as Output;
  } catch {
    throw new ProviderAdapterError(
      provider,
      "invalid-response",
      "The provider returned invalid JSON output.",
      {
        retryable: false,
        failureStage: "transport-parsing",
        diagnostics: [{ code: "invalid_json", path: outputPath }],
      },
    );
  }
}

function modelMatches(expected: ModelSelection, actual: ModelSelection): boolean {
  return (
    expected.company.trim() === actual.company.trim() &&
    expected.modelId === actual.modelId &&
    expected.role === actual.role &&
    expected.promptTemplateVersion === actual.promptTemplateVersion
  );
}

function assertConfiguredModel(
  provider: ProviderId,
  configuredModel: ModelSelection,
  requestModel: ModelSelection,
): void {
  if (configuredModel.company.trim() !== provider || !modelMatches(configuredModel, requestModel)) {
    throw new ProviderAdapterError(
      provider,
      "invalid-request",
      "The request model does not match the exact configured provider model.",
      { retryable: false },
    );
  }
}

function cost(
  pricing: ModelPricing | undefined,
  inputTokens: number,
  outputTokens: number,
): ModelCost {
  return {
    estimatedUsd:
      pricing && inputTokens <= (pricing.maxInputTokens ?? Number.POSITIVE_INFINITY)
        ? (inputTokens * pricing.inputUsdPerMillionTokens +
            outputTokens * pricing.outputUsdPerMillionTokens) /
          1_000_000
        : null,
  };
}

function usage(
  inputTokens: number,
  outputTokens: number,
  pricing: ModelPricing | undefined,
): { readonly usage: ModelUsage; readonly cost: ModelCost } {
  return {
    usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
    cost: cost(pricing, inputTokens, outputTokens),
  };
}

type AnthropicResponse = {
  readonly data: unknown;
  readonly request_id?: string | null;
};

type AnthropicMessagePromise = PromiseLike<unknown> & {
  readonly withResponse?: () => Promise<AnthropicResponse>;
};

export interface AnthropicClient {
  readonly messages: {
    create(
      parameters: MessageCreateParamsNonStreaming,
      options?: {
        readonly signal?: AbortSignal;
        readonly headers?: Readonly<Record<string, string>>;
      },
    ): AnthropicMessagePromise;
  };
}

export interface ProviderAdapterOptions {
  readonly configuredModel: ModelSelection;
  readonly pricing?: ModelPricing;
  readonly retry?: RetryOptions;
}

export interface AnthropicAdapterOptions extends ProviderAdapterOptions {
  /** The endpoint the client reaches, such as Claude on Vertex AI; the Claude API by default. */
  readonly route?: AnthropicRoute;
  /**
   * How often a five-minute cached request still in flight sends a one-token copy of itself so
   * the prefix outlives the call (#2043); 3.5 minutes by default.
   */
  readonly cacheKeepAliveIntervalMs?: number;
  /**
   * The model a refused call retries on once, with a fallback credit (#3120). Unset by default:
   * a refusal then fails the step, as before.
   */
  readonly refusalFallback?: AnthropicRefusalFallback;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function executeWithRetry<T>(
  action: () => Promise<T>,
  options?: RetryOptions,
): Promise<T> {
  const maxRetries = options?.maxRetries ?? 3;
  const baseDelayMs = options?.baseDelayMs ?? 200;
  const maxDelayMs = options?.maxDelayMs ?? 5000;
  const sleep = options?.sleep ?? defaultSleep;

  let attempt = 0;
  while (true) {
    try {
      return await action();
    } catch (error) {
      const isRetryableError = error instanceof ProviderAdapterError ? error.retryable : false;

      if (!isRetryableError || attempt >= maxRetries) {
        throw error;
      }

      attempt += 1;
      const exponential = baseDelayMs * 2 ** (attempt - 1);
      const jitter = Math.random() * (baseDelayMs / 2);
      const providerDelay = error instanceof ProviderAdapterError ? error.retryAfterMs : null;
      // Do not retry earlier than the provider requested. Long waits are
      // returned to the durable orchestration/UI layer instead of hiding an
      // unresponsive sleep inside one adapter call.
      if (providerDelay !== null && providerDelay > maxDelayMs) {
        throw error;
      }
      const delay = Math.min(maxDelayMs, providerDelay ?? exponential + jitter);
      await sleep(delay);
    }
  }
}

function anthropicMessageData(value: unknown): {
  readonly content: readonly { readonly type: string; readonly text?: string }[];
  readonly stop_reason: unknown;
  readonly usage: { readonly input_tokens: number; readonly output_tokens: number };
  readonly rawUsage: unknown;
} {
  if (typeof value !== "object" || value === null) {
    throw new ProviderAdapterError(
      "anthropic",
      "invalid-response",
      "The provider response was malformed.",
    );
  }
  const response = value as {
    readonly content?: unknown;
    readonly stop_reason?: unknown;
    readonly usage?: unknown;
  };
  if (
    !Array.isArray(response.content) ||
    typeof response.usage !== "object" ||
    response.usage === null
  ) {
    throw new ProviderAdapterError(
      "anthropic",
      "invalid-response",
      "The provider response was malformed.",
    );
  }
  const content = response.content.filter(
    (block): block is { readonly type: string; readonly text?: string } =>
      typeof block === "object" &&
      block !== null &&
      "type" in block &&
      typeof block.type === "string",
  );
  const usageValue = response.usage as {
    readonly input_tokens?: unknown;
    readonly output_tokens?: unknown;
  };
  if (
    content.length !== response.content.length ||
    typeof usageValue.input_tokens !== "number" ||
    typeof usageValue.output_tokens !== "number"
  ) {
    throw new ProviderAdapterError(
      "anthropic",
      "invalid-response",
      "The provider response was malformed.",
    );
  }
  return {
    content,
    stop_reason: response.stop_reason,
    usage: { input_tokens: usageValue.input_tokens, output_tokens: usageValue.output_tokens },
    rawUsage: response.usage,
  };
}

function anthropicStopReasonError(
  stopReason: unknown,
  extraDiagnostics: readonly ProviderValidationDiagnostic[] = [],
): ProviderAdapterError {
  const code =
    stopReason === "max_tokens" ||
    stopReason === "refusal" ||
    stopReason === "pause_turn" ||
    stopReason === "model_context_window_exceeded"
      ? stopReason
      : "unexpected_stop_reason";
  return new ProviderAdapterError(
    "anthropic",
    "invalid-response",
    stopReason === "refusal"
      ? "Claude declined the request."
      : "The provider did not complete the structured response.",
    {
      retryable: false,
      diagnostics: [{ code, path: "stop_reason" }, ...extraDiagnostics],
    },
  );
}

/** The refusal's diagnostics: the first refusal's category, and whether the fallback refused too. */
function stopReasonDiagnostics(
  refusal: AnthropicRefusal | undefined,
  fallback: RefusalFallbackRecord | undefined,
  data: unknown,
): readonly ProviderValidationDiagnostic[] {
  if (refusal === undefined) return [];
  return refusalDiagnostics(
    refusal,
    fallback !== undefined && anthropicRefusal(data) !== undefined,
  );
}

export class AnthropicAdapter<
  Input extends JsonValue = JsonValue,
  Output extends JsonValue = JsonValue,
> {
  readonly provider = "anthropic" as const;
  readonly route: AnthropicRoute;
  private readonly client: AnthropicClient;
  private readonly configuredModel: ModelSelection;
  private readonly pricing: ModelPricing | undefined;
  private readonly retry: RetryOptions | undefined;
  private readonly cacheKeepAliveIntervalMs: number | undefined;
  private readonly refusalFallback: AnthropicRefusalFallback | undefined;

  constructor(client: AnthropicClient, options: AnthropicAdapterOptions) {
    this.client = client;
    this.refusalFallback = options.refusalFallback;
    this.route = options.route ?? "anthropic-api";
    this.configuredModel = options.configuredModel;
    this.pricing = options.pricing;
    this.retry = options.retry;
    this.cacheKeepAliveIntervalMs = options.cacheKeepAliveIntervalMs;
  }

  /** One Messages call; with a refusal fallback, it asks for a fallback credit on any refusal. */
  private async send(parameters: MessageCreateParamsNonStreaming, signal: AbortSignal | undefined) {
    const responsePromise = this.client.messages.create(parameters, {
      ...(signal === undefined ? {} : { signal }),
      ...(this.refusalFallback === undefined
        ? {}
        : { headers: { "anthropic-beta": fallbackCreditBeta } }),
    });
    return typeof responsePromise.withResponse === "function"
      ? await responsePromise.withResponse()
      : { data: await responsePromise, request_id: null };
  }

  /** Whether a refused call may retry: a fallback is set, differs, and its switch allows it now. */
  private async refusalFallbackAllowed(request: ModelRequest<Input>): Promise<boolean> {
    const fallback = this.refusalFallback;
    if (fallback === undefined || request.signal?.aborted === true) return false;
    if (fallback.modelId === request.model.modelId) return false;
    return (await fallback.allowed?.()) ?? true;
  }

  /**
   * While a five-minute cached request runs, a copy of it with one output token reads the prefix
   * every few minutes, so the cache lifetime, counted from each request's start, outlives a draft
   * that takes longer than five minutes (#2043). The copy keeps the request's thinking and output
   * format, since a change to either would miss the cache. A request with budgeted thinking
   * cannot run with one output token, so it sends none.
   */
  private startCacheKeepAlive(
    request: ModelRequest<Input>,
    parameters: MessageCreateParamsNonStreaming,
  ): CacheKeepAlive {
    if (anthropicCacheLifetime(request) !== "5m" || parameters.thinking?.type === "enabled") {
      return noCacheKeepAlive;
    }
    const copy: MessageCreateParamsNonStreaming = { ...parameters, max_tokens: 1 };
    return keepCacheAlive(
      async () => {
        const responsePromise = this.client.messages.create(
          copy,
          ...(request.signal === undefined ? [] : [{ signal: request.signal }]),
        );
        const response =
          typeof responsePromise.withResponse === "function"
            ? await responsePromise.withResponse()
            : { data: await responsePromise, request_id: null };
        return accountOpenAIUsage(
          anthropicUsage(anthropicMessageData(response.data).rawUsage),
          this.pricing,
        );
      },
      ...(this.cacheKeepAliveIntervalMs === undefined
        ? []
        : [{ intervalMs: this.cacheKeepAliveIntervalMs }]),
    );
  }

  async execute(request: ModelRequest<Input>): Promise<ModelResponse<Output>> {
    assertConfiguredModel(this.provider, this.configuredModel, request.model);
    assertDataExposureAllowed(this.provider, request.dataPolicy);
    const profileControls = resolveProfileRuntimeControls(
      this.provider,
      this.configuredModel,
      request.model,
      request.maxOutputTokens,
      () =>
        new ProviderAdapterError(
          this.provider,
          "invalid-request",
          "The selected model profile is invalid for this provider request.",
          { retryable: false },
        ),
      request.minimumEffort,
    );
    const maxOutputTokens = resolveMaxOutputTokens(
      this.provider,
      profileControls?.maxOutputTokens ?? request.maxOutputTokens,
    );

    const startTime = Date.now();
    request.onProgress?.({ stage: "started", elapsedMs: 0 });

    let sharedOutput = anthropicSharedOutput(request);
    const outputFormat = (schema: JsonSchema) => ({
      format: normalizeAnthropicOutputSchema(schema),
      ...(profileControls?.provider === "anthropic" && profileControls.effort !== undefined
        ? { effort: profileControls.effort }
        : {}),
    });
    let parameters: MessageCreateParamsNonStreaming = {
      model: request.model.modelId,
      max_tokens: maxOutputTokens,
      ...anthropicPromptLayout(request, serializeJson),
      ...(profileControls?.provider === "anthropic" && profileControls.thinking !== undefined
        ? { thinking: profileControls.thinking }
        : {}),
      output_config: outputFormat(sharedOutput?.schema ?? request.outputSchema),
    };

    // Retried attempts were billed too; their usage joins the response or the final failure.
    let earlier: BilledUsage | undefined;
    return executeWithRetry(async () => {
      let billed: BilledUsage | undefined;
      const keepAlive = this.startCacheKeepAlive(request, parameters);
      try {
        let response = await this.send(parameters, request.signal);
        let message = anthropicMessageData(response.data);
        billed = addBilledUsage(
          await keepAlive.stop(),
          accountOpenAIUsage(anthropicUsage(message.rawUsage), this.pricing),
        );
        const refusal = anthropicRefusal(response.data);
        let refusalFallback: RefusalFallbackRecord | undefined;
        let answeredBy = request.model.modelId;
        const fallback = this.refusalFallback;
        if (
          refusal !== undefined &&
          fallback !== undefined &&
          (await this.refusalFallbackAllowed(request))
        ) {
          answeredBy = fallback.modelId;
          response = await this.send(
            refusalFallbackParameters(parameters, fallback.modelId, refusal),
            request.signal,
          );
          message = anthropicMessageData(response.data);
          billed = addBilledUsage(
            billed,
            accountOpenAIUsage(anthropicUsage(message.rawUsage), fallback.pricing),
          );
          refusalFallback = {
            fromModel: request.model.modelId,
            category: refusal.category,
            credit: refusal.creditToken !== null,
          };
        }
        if (message.stop_reason !== "end_turn") {
          throw anthropicStopReasonError(
            message.stop_reason,
            stopReasonDiagnostics(refusal, refusalFallback, response.data),
          );
        }
        const textBlock = message.content.find((block) => block.type === "text");
        if (typeof textBlock?.text !== "string" || textBlock.text.trim() === "") {
          throw new ProviderAdapterError(
            this.provider,
            "invalid-response",
            "The provider returned no structured text output.",
            {
              retryable: false,
              diagnostics: [{ code: "missing_text", path: "content" }],
            },
          );
        }
        const parsed = parseJson<Output>(this.provider, textBlock.text, "content");
        const output =
          sharedOutput === undefined ? parsed : (sharedOutput.read(parsed) as Output | undefined);
        if (output === undefined) {
          const returned = sharedOutput?.otherMember(parsed);
          // The next try may only answer this call: the shared format would allow the same mistake.
          sharedOutput = anthropicSharedOutput(request, "requested");
          if (sharedOutput !== undefined) {
            parameters = { ...parameters, output_config: outputFormat(sharedOutput.schema) };
          }
          throw new ProviderAdapterError(
            this.provider,
            "invalid-response",
            "The provider did not return the requested output.",
            {
              retryable: true,
              diagnostics: [
                { code: "missing_output", path: request.outputName },
                ...(returned === undefined
                  ? []
                  : [{ code: "other_output_returned", path: returned }]),
              ],
            },
          );
        }
        const accounting = addBilledUsage(earlier, billed);
        const elapsedMs = Date.now() - startTime;
        request.onProgress?.({
          stage: "completed",
          elapsedMs,
          tokensObserved: accounting.usage.totalTokens,
        });
        return {
          output,
          contextSnapshotId: request.contextSnapshotId,
          provider: this.provider,
          company: this.provider,
          route: this.route,
          ...(refusalFallback === undefined ? {} : { refusalFallback }),
          modelId: answeredBy,
          providerRequestId: response.request_id ?? null,
          structuredOutputSha256: hashStructuredOutput(output),
          ...accounting,
        };
      } catch (error) {
        const failure = withBilledUsage(
          normalizeProviderError(this.provider, error, this.route),
          addBilledUsage(earlier, addBilledUsage(billed, await keepAlive.stop())),
        );
        earlier = failure.billed ?? undefined;
        throw failure;
      }
    }, this.retry);
  }
}

type OpenAIResponse = OpenAIResponseType & { readonly _request_id?: string | null };
type OpenAIResponseType = import("openai/resources/responses/responses.js").Response;

export interface OpenAIClient {
  readonly responses: {
    create(
      parameters: ResponseCreateParamsNonStreaming,
      options?: { readonly signal?: AbortSignal },
    ): PromiseLike<OpenAIResponse>;
  };
}

export class OpenAIAdapter<
  Input extends JsonValue = JsonValue,
  Output extends JsonValue = JsonValue,
> {
  readonly provider = "openai" as const;
  readonly route = "openai-api" as const;
  private readonly client: OpenAIClient;
  private readonly configuredModel: ModelSelection;
  private readonly pricing: ModelPricing | undefined;
  private readonly retry: RetryOptions | undefined;

  constructor(client: OpenAIClient, options: ProviderAdapterOptions) {
    this.client = client;
    this.configuredModel = options.configuredModel;
    this.pricing = options.pricing;
    this.retry = options.retry;
  }

  async execute(request: ModelRequest<Input>): Promise<ModelResponse<Output>> {
    assertConfiguredModel(this.provider, this.configuredModel, request.model);
    assertDataExposureAllowed(this.provider, request.dataPolicy);
    const profileControls = resolveProfileRuntimeControls(
      this.provider,
      this.configuredModel,
      request.model,
      request.maxOutputTokens,
      () =>
        new ProviderAdapterError(
          this.provider,
          "invalid-request",
          "The selected model profile is invalid for this provider request.",
          { retryable: false },
        ),
      request.minimumEffort,
    );
    const maxOutputTokens = resolveMaxOutputTokens(
      this.provider,
      profileControls?.maxOutputTokens ?? request.maxOutputTokens,
    );

    const startTime = Date.now();
    request.onProgress?.({ stage: "started", elapsedMs: 0 });

    const parameters: ResponseCreateParamsNonStreaming = {
      model: request.model.modelId,
      max_output_tokens: maxOutputTokens,
      ...openAIPromptLayout(request, serializeJson),
      store: false,
      ...(profileControls?.provider === "openai" && profileControls.reasoning !== undefined
        ? { reasoning: profileControls.reasoning }
        : {}),
      text: {
        format: {
          type: "json_schema",
          name: request.outputName,
          schema: request.outputSchema,
          strict: true,
        },
      },
    };

    // Retried attempts were billed too; their usage joins the response or the final failure.
    let earlier: BilledUsage | undefined;
    return executeWithRetry(async () => {
      let billed: BilledUsage | undefined;
      try {
        const response = await this.client.responses.create(
          parameters,
          ...(request.signal === undefined ? [] : [{ signal: request.signal }]),
        );
        billed = accountOpenAIUsage(response.usage, this.pricing);
        const output = parseJson<Output>(this.provider, response.output_text, "output_text");
        const accounting = addBilledUsage(earlier, billed);
        const elapsedMs = Date.now() - startTime;
        request.onProgress?.({
          stage: "completed",
          elapsedMs,
          tokensObserved: accounting.usage.totalTokens,
        });
        return {
          output,
          contextSnapshotId: request.contextSnapshotId,
          provider: this.provider,
          company: this.provider,
          route: this.route,
          modelId: request.model.modelId,
          providerRequestId: response._request_id ?? null,
          structuredOutputSha256: hashStructuredOutput(output),
          ...accounting,
        };
      } catch (error) {
        const failure = withBilledUsage(
          normalizeProviderError(this.provider, error, this.route),
          addBilledUsage(earlier, billed),
        );
        earlier = failure.billed ?? undefined;
        throw failure;
      }
    }, this.retry);
  }
}

export function createAnthropicAdapter<
  Input extends JsonValue = JsonValue,
  Output extends JsonValue = JsonValue,
>(client: AnthropicClient, options: AnthropicAdapterOptions): AnthropicAdapter<Input, Output> {
  return new AnthropicAdapter<Input, Output>(client, options);
}

export function createOpenAIAdapter<
  Input extends JsonValue = JsonValue,
  Output extends JsonValue = JsonValue,
>(client: OpenAIClient, options: ProviderAdapterOptions): OpenAIAdapter<Input, Output> {
  return new OpenAIAdapter<Input, Output>(client, options);
}

export interface LocalClient {
  readonly endpoint?: string;
  readonly fetch?: typeof fetch;
}

export class LocalModelAdapter<
  Input extends JsonValue = JsonValue,
  Output extends JsonValue = JsonValue,
> {
  readonly provider = "local" as const;
  readonly route = "local" as const;
  private readonly endpoint: string;
  private readonly fetchImpl: typeof fetch;
  private readonly configuredModel: ModelSelection;
  private readonly pricing: ModelPricing | undefined;
  private readonly retry: RetryOptions | undefined;

  constructor(client: LocalClient = {}, options: ProviderAdapterOptions) {
    this.endpoint = client.endpoint ?? "http://127.0.0.1:11434/v1";
    this.fetchImpl = client.fetch ?? globalThis.fetch;
    this.configuredModel = options.configuredModel;
    this.pricing = options.pricing;
    this.retry = options.retry;
  }

  async execute(request: ModelRequest<Input>): Promise<ModelResponse<Output>> {
    if (this.configuredModel.profile !== undefined || request.model.profile !== undefined) {
      throw new ProviderAdapterError(
        this.provider,
        "invalid-request",
        "Model profiles are not supported by the local runtime yet.",
        {
          retryable: false,
          diagnostics: [{ code: "profile_runtime_unsupported", path: "model.profile" }],
        },
      );
    }
    assertConfiguredModel(this.provider, this.configuredModel, request.model);
    assertDataExposureAllowed(this.provider, request.dataPolicy);
    const maxOutputTokens = resolveMaxOutputTokens(this.provider, request.maxOutputTokens);

    const startTime = Date.now();
    request.onProgress?.({ stage: "started", elapsedMs: 0 });

    const payload = {
      model: request.model.modelId,
      max_tokens: maxOutputTokens,
      messages: [
        { role: "system", content: request.systemPrompt },
        { role: "user", content: serializeJson(request.input) },
      ],
      response_format: {
        type: "json_object",
      },
      temperature: 0.1,
    };

    return executeWithRetry(async () => {
      try {
        const url = `${this.endpoint.replace(/\/+$/u, "")}/chat/completions`;
        const res = await this.fetchImpl(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
          ...(request.signal === undefined ? {} : { signal: request.signal }),
        });

        if (!res.ok) {
          const status = res.status;
          const retryAfterMs = parseRetryAfterMs({ headers: res.headers });
          throw new ProviderAdapterError(
            this.provider,
            status >= 500 ? "transient" : status === 429 ? "rate-limit" : "invalid-request",
            `Local model server returned status ${status}`,
            { status, ...(retryAfterMs === undefined ? {} : { retryAfterMs }) },
          );
        }

        const data = (await res.json()) as {
          readonly id?: string;
          readonly choices?: readonly {
            readonly message?: { readonly content?: string };
          }[];
          readonly usage?: {
            readonly prompt_tokens?: number;
            readonly completion_tokens?: number;
            readonly total_tokens?: number;
          };
        };

        const content = data.choices?.[0]?.message?.content ?? "";
        const output = parseJson<Output>(this.provider, content);
        const inputTokens = data.usage?.prompt_tokens ?? 0;
        const outputTokens = data.usage?.completion_tokens ?? 0;
        const accounting = usage(inputTokens, outputTokens, this.pricing);
        const elapsedMs = Date.now() - startTime;

        request.onProgress?.({
          stage: "completed",
          elapsedMs,
          tokensObserved: accounting.usage.totalTokens,
        });

        return {
          output,
          contextSnapshotId: request.contextSnapshotId,
          provider: this.provider,
          company: this.provider,
          route: this.route,
          modelId: request.model.modelId,
          providerRequestId: data.id ?? null,
          structuredOutputSha256: hashStructuredOutput(output),
          ...accounting,
        };
      } catch (error) {
        throw normalizeProviderError(this.provider, error, this.route);
      }
    }, this.retry);
  }
}

export function createLocalModelAdapter<
  Input extends JsonValue = JsonValue,
  Output extends JsonValue = JsonValue,
>(client: LocalClient = {}, options: ProviderAdapterOptions): LocalModelAdapter<Input, Output> {
  return new LocalModelAdapter<Input, Output>(client, options);
}

/** Checking a hosted API key through the model lookup endpoint, before any billed call. */
export * from "./api-key-check.js";
export { addBilledUsage } from "./billed-usage.js";
export * from "./deepinfra-glm.js";
/**
 * Model discovery: which model ids a configured credential can actually reach.
 *
 * Re-exported here because this package publishes one entry point. Discovery
 * only uses this module's error types inside function bodies, so the cycle is
 * resolved before anything reads it.
 */
export * from "./discovery.js";
export * from "./google-gemini.js";
export * from "./mistral.js";
