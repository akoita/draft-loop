import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ModelSelection } from "@draft-loop/domain";

import { anthropicUsage } from "./anthropic-usage.js";
import {
  claudeApiErrorCauseDiagnostics,
  claudeOAuthRefreshContentionDiagnosticCode,
} from "./claude-api-error-cause.js";
import { captureUnknownClaudeCategories } from "./claude-category-capture.js";
import { codexSessionModelUnsupportedError } from "./codex-session-model-error.js";
import {
  assertDataExposureAllowed,
  type JsonValue,
  type ModelRequest,
  type ModelResponse,
  type ModelUsage,
  ProviderAdapterError,
} from "./index.js";
import { accountOpenAIUsage } from "./openai-usage.js";
import { resolveClaudeSessionProfileControls } from "./session-profile-controls.js";
import { isUsageLimitText, usageLimitError } from "./usage-limit.js";

export { codexSessionModelUnsupportedDiagnosticCode } from "./codex-session-model-error.js";
export { usageLimitDiagnosticCode } from "./usage-limit.js";

export const defaultUserSessionTimeoutMs = 600_000;
export const maximumUserSessionTimeoutMs = 1_200_000;
const defaultMaxOutputBytes = 1_048_576;
const maximumMaxOutputTokens = 32_768;
const defaultMaxOutputTokens = 4_096;
const minimumAnthropicThinkingTokens = 1_024;
const minimumClaudeOutputTokensWithThinking = minimumAnthropicThinkingTokens * 2;

const anthropicSecretEnvironmentNames = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
] as const;
const claudeAuxiliaryTrafficEnvironmentNames = [
  "CLAUDE_CODE_DISABLE_TERMINAL_TITLE",
  "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
] as const;
const anthropicControlledEnvironmentNames = [
  ...anthropicSecretEnvironmentNames,
  ...claudeAuxiliaryTrafficEnvironmentNames,
  "MAX_THINKING_TOKENS",
  "CLAUDE_CODE_DISABLE_THINKING",
] as const;
const anthropicProfileControlEnvironmentNames = [
  "CLAUDE_CODE_EFFORT_LEVEL",
  "MAX_THINKING_TOKENS",
  "CLAUDE_CODE_DISABLE_THINKING",
  "CLAUDE_CODE_DISABLE_ADAPTIVE_THINKING",
] as const;
const openAISecretEnvironmentNames = [
  "OPENAI_API_KEY",
  "CODEX_API_KEY",
  "OPENAI_BASE_URL",
] as const;

export interface UserSessionProcessOptions {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stdin: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs: number;
  readonly maxOutputBytes: number;
}

export interface UserSessionProcessResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type UserSessionProcessRunner = (
  command: string,
  args: readonly string[],
  options: UserSessionProcessOptions,
) => Promise<UserSessionProcessResult>;

type ProcessFailureReason = "cancelled" | "missing-runtime" | "output-limit" | "spawn" | "timeout";

/** A runner-level failure without subprocess output or credentials. */
export class UserSessionProcessError extends Error {
  readonly reason: ProcessFailureReason;

  constructor(reason: ProcessFailureReason) {
    super(`The user-session process failed (${reason}).`);
    this.name = "UserSessionProcessError";
    this.reason = reason;
  }
}

function terminateProcessTree(child: ReturnType<typeof spawn>): void {
  if (child.pid === undefined) return;
  try {
    if (process.platform === "win32") {
      const killer = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        shell: false,
        stdio: "ignore",
        windowsHide: true,
      });
      killer.unref();
    } else {
      process.kill(-child.pid, "SIGKILL");
    }
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      // The child may already have exited.
    }
  }
}

export const runUserSessionProcess: UserSessionProcessRunner = async (command, args, options) =>
  new Promise<UserSessionProcessResult>((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let outputBytes = 0;
    let settled = false;
    let timedOut = false;

    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: { ...options.env },
      detached: process.platform !== "win32",
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    const finishWithError = (error: UserSessionProcessError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      terminateProcessTree(child);
      reject(error);
    };
    const append = (target: "stderr" | "stdout", chunk: Buffer | string) => {
      const text = chunk.toString();
      outputBytes += Buffer.byteLength(text);
      if (outputBytes > options.maxOutputBytes) {
        finishWithError(new UserSessionProcessError("output-limit"));
        return;
      }
      if (target === "stdout") stdout += text;
      else stderr += text;
    };
    const abort = () => finishWithError(new UserSessionProcessError("cancelled"));
    const timer = setTimeout(() => {
      timedOut = true;
      finishWithError(new UserSessionProcessError("timeout"));
    }, options.timeoutMs);

    child.stdout?.on("data", (chunk: Buffer) => append("stdout", chunk));
    child.stderr?.on("data", (chunk: Buffer) => append("stderr", chunk));
    child.on("error", (error: NodeJS.ErrnoException) => {
      finishWithError(
        new UserSessionProcessError(error.code === "ENOENT" ? "missing-runtime" : "spawn"),
      );
    });
    child.on("close", (exitCode) => {
      if (settled || timedOut) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      resolve({ exitCode, stdout, stderr });
    });

    if (options.signal?.aborted) {
      abort();
      return;
    }
    options.signal?.addEventListener("abort", abort, { once: true });
    child.stdin?.end(options.stdin, "utf8");
  });

export interface UserSessionAdapterOptions {
  readonly configuredModel: ModelSelection;
  readonly runner?: UserSessionProcessRunner;
  readonly command?: string;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
  readonly environment?: Readonly<Record<string, string | undefined>>;
}

/** The effort levels accepted by the Claude CLI `--effort` flag. */
export const claudeEffortLevels = ["low", "medium", "high", "xhigh", "max"] as const;
export type ClaudeEffortLevel = (typeof claudeEffortLevels)[number];

export interface AnthropicClaudeUserSessionAdapterOptions extends UserSessionAdapterOptions {
  readonly localClaudeCategoryCaptureParent?: string;
  /**
   * Optional Claude CLI effort level, passed as `--effort <level>`. When
   * absent, the CLI arguments and environment are unchanged.
   */
  readonly effort?: ClaudeEffortLevel;
}

export interface UserSessionLoginStatus {
  readonly available: boolean;
  readonly authenticated: boolean;
}

export interface UserSessionProbeOptions {
  readonly runner?: UserSessionProcessRunner;
  readonly command?: string;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
  readonly environment?: Readonly<Record<string, string | undefined>>;
}

function sanitizedEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
  names: readonly string[],
): Record<string, string | undefined> {
  const normalizedNames = new Set(names.map((name) => asciiLowercase(name)));
  const sanitized = { ...environment };
  for (const name of Object.keys(sanitized)) {
    if (normalizedNames.has(asciiLowercase(name))) delete sanitized[name];
  }
  return sanitized;
}

function asciiLowercase(value: string): string {
  return value.replace(/[A-Z]/gu, (character) =>
    String.fromCharCode(character.charCodeAt(0) + 0x20),
  );
}

async function withPrivateTemporaryDirectory<T>(
  action: (directory: string) => Promise<T>,
): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), "draft-loop-provider-"));
  await chmod(directory, 0o700);
  let output: T;
  try {
    output = await action(directory);
  } catch (error) {
    // On Windows a killed runtime can still hold its working directory, so
    // cleanup may fail. That failure must never replace the request's error.
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
  // A finished request must not fail because cleanup failed. Retry briefly
  // while the runtime exits, then leave the private (0700) directory behind.
  await rm(directory, { recursive: true, force: true }).catch(() =>
    rm(directory, { recursive: true, force: true, maxRetries: 2, retryDelay: 250 }).catch(
      () => undefined,
    ),
  );
  return output;
}

function assertExactModel(
  provider: "anthropic" | "openai",
  configured: ModelSelection,
  requested: ModelSelection,
): void {
  if (
    configured.company.trim() !== provider ||
    requested.company.trim() !== provider ||
    configured.modelId !== requested.modelId ||
    configured.role !== requested.role ||
    configured.promptTemplateVersion !== requested.promptTemplateVersion
  ) {
    throw new ProviderAdapterError(
      provider,
      "invalid-request",
      "The request model does not match the exact configured provider model.",
      { retryable: false },
    );
  }
}

function assertNoModelProfile(
  provider: "openai",
  configured: ModelSelection,
  requested: ModelSelection,
): void {
  if (configured.profile === undefined && requested.profile === undefined) return;
  throw new ProviderAdapterError(
    provider,
    "invalid-request",
    "Model profiles are not supported by this user-session runtime yet.",
    {
      retryable: false,
      diagnostics: [{ code: "profile_generation_cap", path: "model.profile" }],
    },
  );
}

function resolveOutputTokenLimit(
  provider: "anthropic" | "openai",
  value: number | undefined,
): number {
  const limit = value ?? defaultMaxOutputTokens;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > maximumMaxOutputTokens) {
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
  return limit;
}

function resolveClaudeEffort(value: unknown): ClaudeEffortLevel | undefined {
  if (value === undefined) return undefined;
  if (!(claudeEffortLevels as readonly unknown[]).includes(value)) {
    throw new ProviderAdapterError("anthropic", "invalid-request", "The effort level is invalid.", {
      retryable: false,
      diagnostics: [{ code: "invalid_effort_level", path: "effort" }],
    });
  }
  return value as ClaudeEffortLevel;
}

function resolveClaudeThinkingTokenLimit(maxOutputTokens: number): number {
  if (maxOutputTokens < minimumClaudeOutputTokensWithThinking) return 0;
  return Math.floor(maxOutputTokens / 2);
}

function resolveUserSessionTimeout(
  provider: "anthropic" | "openai",
  value: number | undefined,
): number {
  const timeoutMs = value ?? defaultUserSessionTimeoutMs;
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > maximumUserSessionTimeoutMs
  ) {
    throw new ProviderAdapterError(
      provider,
      "invalid-request",
      "The user-session timeout is invalid.",
      {
        retryable: false,
        diagnostics: [{ code: "invalid_user_session_timeout", path: "timeoutMs" }],
      },
    );
  }
  return timeoutMs;
}

function validTokenCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function structuredOutput<Output extends JsonValue>(
  provider: "anthropic" | "openai",
  value: unknown,
  path: string,
): Output {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error("not JSON");
    return JSON.parse(serialized) as Output;
  } catch {
    throw new ProviderAdapterError(
      provider,
      "invalid-response",
      "The provider returned invalid JSON output.",
      {
        retryable: false,
        failureStage: "transport-parsing",
        diagnostics: [{ code: "invalid_json", path }],
      },
    );
  }
}

function parseJson<Output extends JsonValue>(
  provider: "anthropic" | "openai",
  text: unknown,
  path: string,
): Output {
  if (typeof text !== "string" || text.trim() === "") {
    throw new ProviderAdapterError(
      provider,
      "invalid-response",
      "The provider returned no structured output.",
      {
        retryable: false,
        failureStage: "transport-parsing",
        diagnostics: [{ code: "missing_output", path }],
      },
    );
  }
  try {
    return structuredOutput<Output>(provider, JSON.parse(text), path);
  } catch (error) {
    if (error instanceof ProviderAdapterError) throw error;
    throw new ProviderAdapterError(
      provider,
      "invalid-response",
      "The provider returned invalid JSON output.",
      {
        retryable: false,
        failureStage: "transport-parsing",
        diagnostics: [{ code: "invalid_json", path }],
      },
    );
  }
}

function responseHash(value: JsonValue): string {
  return createHash("sha256").update(JSON.stringify(value), "utf8").digest("hex");
}

function assertOutputWithinLimit(provider: "openai", outputTokens: number, limit: number): void {
  if (outputTokens <= limit) return;
  throw new ProviderAdapterError(
    provider,
    "invalid-response",
    "The user-session runtime exceeded the requested output-token budget.",
    {
      retryable: false,
      failureStage: "output-token-budget-exceeded",
      diagnostics: [{ code: "output_token_budget_exceeded", path: "usage.outputTokens" }],
    },
  );
}

function resultOrError(
  provider: "anthropic" | "openai",
  result: UserSessionProcessResult,
): UserSessionProcessResult {
  if (result.exitCode === 0) return result;
  if (provider === "openai") {
    const unsupportedModelError = codexSessionModelUnsupportedError(provider, result);
    if (unsupportedModelError !== undefined) throw unsupportedModelError;
  }
  const rawDetails = `${result.stdout}\n${result.stderr}`;
  const details = rawDetails.toLowerCase();
  if (isUsageLimitText(details)) throw usageLimitError(provider, rawDetails);
  let code: "authentication" | "quota-exhausted" | "rate-limit" | "unknown" = "unknown";
  if (
    details.includes("not logged in") ||
    details.includes("login required") ||
    details.includes("authentication") ||
    details.includes("unauthorized")
  ) {
    code = "authentication";
  } else if (
    details.includes("insufficient_quota") ||
    details.includes("quota exhausted") ||
    details.includes("quota exceeded")
  ) {
    code = "quota-exhausted";
  } else if (
    details.includes("rate limit") ||
    details.includes("rate_limit") ||
    details.includes("too many requests")
  ) {
    code = "rate-limit";
  }
  throw new ProviderAdapterError(
    provider,
    code,
    code === "unknown"
      ? "The user-session provider request failed."
      : `The user-session provider request failed (${code}).`,
    { retryable: code === "rate-limit" },
  );
}

function normalizeProcessError(
  provider: "anthropic" | "openai",
  error: unknown,
): ProviderAdapterError {
  if (error instanceof ProviderAdapterError) return error;
  if (error instanceof UserSessionProcessError) {
    if (error.reason === "cancelled") {
      return new ProviderAdapterError(
        provider,
        "cancelled",
        "The user-session request was cancelled.",
        {
          retryable: false,
        },
      );
    }
    if (error.reason === "timeout") {
      return new ProviderAdapterError(provider, "timeout", "The user-session request timed out.");
    }
    if (error.reason === "missing-runtime") {
      return new ProviderAdapterError(
        provider,
        "invalid-request",
        "The required user-session runtime is not installed or is unavailable.",
        { retryable: false, diagnostics: [{ code: "runtime_unavailable", path: "runtime" }] },
      );
    }
    if (error.reason === "output-limit") {
      return new ProviderAdapterError(
        provider,
        "invalid-response",
        "The user-session runtime produced too much process output.",
        { retryable: false, diagnostics: [{ code: "process_output_limit", path: "runtime" }] },
      );
    }
  }
  return new ProviderAdapterError(
    provider,
    "unknown",
    "The user-session provider request failed.",
    {
      retryable: false,
    },
  );
}

function assertBoundedResult(
  provider: "anthropic" | "openai",
  result: UserSessionProcessResult,
  maxOutputBytes: number,
): void {
  if (Buffer.byteLength(result.stdout) + Buffer.byteLength(result.stderr) <= maxOutputBytes) return;
  throw new ProviderAdapterError(
    provider,
    "invalid-response",
    "The user-session runtime produced too much process output.",
    { retryable: false, diagnostics: [{ code: "process_output_limit", path: "runtime" }] },
  );
}

interface ClaudeJsonResult {
  readonly type?: unknown;
  readonly subtype?: unknown;
  readonly is_error?: unknown;
  readonly api_error_status?: unknown;
  readonly result?: unknown;
  readonly terminal_reason?: unknown;
  readonly stop_reason?: unknown;
  readonly session_id?: unknown;
  readonly structured_output?: unknown;
  readonly usage?: unknown;
  readonly permission_denials?: unknown;
  readonly tool_use?: unknown;
  readonly tool_uses?: unknown;
}

const claudeErrorSubtypeDiagnosticCodes = new Map([
  ["success", "claude_error_subtype_success"],
  ["error_max_turns", "claude_error_subtype_error_max_turns"],
  ["error_during_execution", "claude_error_subtype_error_during_execution"],
  ["error_max_budget_usd", "claude_error_subtype_error_max_budget_usd"],
  [
    "error_max_structured_output_retries",
    "claude_error_subtype_error_max_structured_output_retries",
  ],
]);

const claudeTerminalReasonDiagnosticCodes = new Map([
  ["api_error", "claude_terminal_reason_api_error"],
  ["completed", "claude_terminal_reason_completed"],
  ["max_turns", "claude_terminal_reason_max_turns"],
  ["tool_deferred", "claude_terminal_reason_tool_deferred"],
  ["aborted_streaming", "claude_terminal_reason_aborted_streaming"],
  ["aborted_tools", "claude_terminal_reason_aborted_tools"],
  ["hook_stopped", "claude_terminal_reason_hook_stopped"],
  ["stop_hook_prevented", "claude_terminal_reason_stop_hook_prevented"],
  ["blocking_limit", "claude_terminal_reason_blocking_limit"],
  ["rapid_refill_breaker", "claude_terminal_reason_rapid_refill_breaker"],
  ["prompt_too_long", "claude_terminal_reason_prompt_too_long"],
  ["image_error", "claude_terminal_reason_image_error"],
  ["model_error", "claude_terminal_reason_model_error"],
  ["structured_output_retry_exhausted", "claude_terminal_reason_structured_output_retry_exhausted"],
]);

const claudeCategoryCaptureKnownSubtypes = new Set(claudeErrorSubtypeDiagnosticCodes.keys());
const claudeCategoryCaptureKnownTerminalReasons = new Set(
  claudeTerminalReasonDiagnosticCodes.keys(),
);

const claudeStopReasonDiagnosticCodes = new Map([
  ["end_turn", "claude_stop_reason_end_turn"],
  ["max_tokens", "claude_stop_reason_max_tokens"],
  ["stop_sequence", "claude_stop_reason_stop_sequence"],
  ["tool_use", "claude_stop_reason_tool_use"],
  ["pause_turn", "claude_stop_reason_pause_turn"],
  ["refusal", "claude_stop_reason_refusal"],
  ["model_context_window_exceeded", "claude_stop_reason_model_context_window_exceeded"],
]);

function claudeFieldDiagnostic(
  value: unknown,
  path: string,
  prefix: string,
  allowlistedCodes: ReadonlyMap<string, string>,
): { readonly code: string; readonly path: string } {
  if (value === undefined || value === null) {
    return { code: `${prefix}_unavailable`, path };
  }
  const code = typeof value === "string" ? allowlistedCodes.get(value) : undefined;
  return { code: code ?? `${prefix}_unrecognized`, path };
}

function claudeStructuredErrorDiagnostics(
  response: ClaudeJsonResult,
): readonly { readonly code: string; readonly path: string }[] {
  return [
    claudeFieldDiagnostic(
      response.subtype,
      "subtype",
      "claude_error_subtype",
      claudeErrorSubtypeDiagnosticCodes,
    ),
    claudeFieldDiagnostic(
      response.terminal_reason,
      "terminal_reason",
      "claude_terminal_reason",
      claudeTerminalReasonDiagnosticCodes,
    ),
    claudeFieldDiagnostic(
      response.stop_reason,
      "stop_reason",
      "claude_stop_reason",
      claudeStopReasonDiagnosticCodes,
    ),
  ];
}

function mapClaudeStructuredError(response: ClaudeJsonResult): ProviderAdapterError {
  const status =
    typeof response.api_error_status === "number" && Number.isFinite(response.api_error_status)
      ? response.api_error_status
      : undefined;
  const statusMetadata = status === undefined ? {} : { status };
  const diagnostics = claudeStructuredErrorDiagnostics(response);
  const safeResult = typeof response.result === "string" ? response.result.toLowerCase() : "";
  if ((status === 429 || status === undefined) && isUsageLimitText(safeResult)) {
    return usageLimitError("anthropic", safeResult, { ...statusMetadata, diagnostics });
  }
  if (status === 429) {
    const quota = safeResult.includes("quota");
    return new ProviderAdapterError(
      "anthropic",
      quota ? "quota-exhausted" : "rate-limit",
      quota
        ? "The user-session provider quota is exhausted."
        : "The user-session provider rate limit was reached.",
      { ...statusMetadata, retryable: !quota, diagnostics },
    );
  }
  if (status === 401 || status === 403) {
    return new ProviderAdapterError(
      "anthropic",
      "authentication",
      "The user-session provider is not authenticated.",
      { ...statusMetadata, retryable: false, diagnostics },
    );
  }
  if (status === 404) {
    return new ProviderAdapterError(
      "anthropic",
      "invalid-request",
      "The Claude session does not offer the selected model. Update the installed claude CLI or choose another model.",
      { ...statusMetadata, retryable: false, diagnostics },
    );
  }
  if (status !== undefined && status >= 500) {
    return new ProviderAdapterError(
      "anthropic",
      "transient",
      "The user-session provider encountered a transient error.",
      { ...statusMetadata, retryable: true, diagnostics },
    );
  }
  if (status === undefined && response.terminal_reason === "api_error") {
    const causeDiagnostics = claudeApiErrorCauseDiagnostics(response.result);
    if (causeDiagnostics.some(({ code }) => code === claudeOAuthRefreshContentionDiagnosticCode)) {
      return new ProviderAdapterError(
        "anthropic",
        "authentication",
        "Claude sign-in could not be refreshed. Wait a minute and retry. If the problem persists, close other Claude Code processes, then sign in again.",
        {
          retryable: false,
          diagnostics: [...diagnostics, ...causeDiagnostics],
        },
      );
    }
    return new ProviderAdapterError(
      "anthropic",
      "transient",
      "The user-session provider encountered a transient error.",
      {
        retryable: true,
        diagnostics: [...diagnostics, ...causeDiagnostics],
      },
    );
  }
  if (
    response.subtype === "error_max_structured_output_retries" &&
    response.stop_reason === "max_tokens"
  ) {
    // Same classification as assertOutputWithinLimit so the orchestrator can
    // offer a concise-output retry through the existing retry feedback.
    return new ProviderAdapterError(
      "anthropic",
      "invalid-response",
      "The user-session runtime exceeded the requested output-token budget.",
      {
        ...statusMetadata,
        retryable: false,
        failureStage: "output-token-budget-exceeded",
        diagnostics: [
          ...diagnostics,
          { code: "output_token_budget_exceeded", path: "usage.outputTokens" },
        ],
      },
    );
  }
  if (response.subtype === "error_max_structured_output_retries") {
    // The runtime gave up producing a schema-valid reply for a reason other
    // than the output budget. Another attempt can succeed, so offer a retry.
    return new ProviderAdapterError(
      "anthropic",
      "invalid-response",
      "The user-session runtime did not return a schema-valid structured response.",
      { ...statusMetadata, retryable: true, diagnostics },
    );
  }
  return new ProviderAdapterError(
    "anthropic",
    "unknown",
    "The user-session provider request failed.",
    { ...statusMetadata, retryable: false, diagnostics },
  );
}

async function mapClaudeStructuredErrorWithLocalCapture(
  response: ClaudeJsonResult,
  captureParent: string | undefined,
): Promise<ProviderAdapterError> {
  const error = mapClaudeStructuredError(response);
  if (captureParent === undefined) return error;

  const outcome = await captureUnknownClaudeCategories({
    captureParent,
    subtype: response.subtype,
    terminalReason: response.terminal_reason,
    knownSubtypes: claudeCategoryCaptureKnownSubtypes,
    knownTerminalReasons: claudeCategoryCaptureKnownTerminalReasons,
  });
  if (outcome === "not-needed") return error;

  return new ProviderAdapterError(error.provider, error.code, error.message, {
    retryable: error.retryable,
    ...(error.status === null ? {} : { status: error.status }),
    ...(error.requestId === null ? {} : { requestId: error.requestId }),
    ...(error.retryAfterMs === null ? {} : { retryAfterMs: error.retryAfterMs }),
    ...(error.usageLimitResetsAt === null ? {} : { usageLimitResetsAt: error.usageLimitResetsAt }),
    ...(error.failureStage === null ? {} : { failureStage: error.failureStage }),
    diagnostics: [
      ...error.diagnostics,
      {
        code:
          outcome === "saved"
            ? "local_claude_category_capture_saved"
            : "local_claude_category_capture_failed",
        path: "local_claude_category_capture",
      },
    ],
  });
}

function parseClaudeStructuredError(text: string): ClaudeJsonResult | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
  const response = parsed as ClaudeJsonResult;
  if (response.type !== "result" || response.is_error !== true) return undefined;
  return response;
}

async function parseClaudeResult<Output extends JsonValue>(
  text: string,
  captureParent: string | undefined,
): Promise<{
  readonly output: Output;
  readonly usage: ModelUsage;
  readonly sessionId: string;
}> {
  const response = parseJson<JsonValue>("anthropic", text, "stdout") as ClaudeJsonResult;
  const usage = response.usage as
    | { readonly input_tokens?: unknown; readonly output_tokens?: unknown }
    | undefined;
  const hasToolUse =
    response.tool_use !== undefined ||
    response.tool_uses !== undefined ||
    (Array.isArray(response.permission_denials) && response.permission_denials.length > 0);
  if (hasToolUse) {
    throw new ProviderAdapterError(
      "anthropic",
      "invalid-response",
      "The user-session runtime attempted prohibited tool use.",
      {
        retryable: false,
        failureStage: "transport-parsing",
        diagnostics: [{ code: "tool_use_reported", path: "stdout" }],
      },
    );
  }
  if (response.is_error === true) {
    throw await mapClaudeStructuredErrorWithLocalCapture(response, captureParent);
  }
  if (
    response.type !== "result" ||
    response.subtype !== "success" ||
    response.is_error !== false ||
    typeof response.session_id !== "string" ||
    response.session_id.trim() === "" ||
    response.structured_output === undefined ||
    !validTokenCount(usage?.input_tokens) ||
    !validTokenCount(usage.output_tokens)
  ) {
    throw new ProviderAdapterError(
      "anthropic",
      "invalid-response",
      "The user-session runtime returned a malformed response.",
      {
        retryable: false,
        failureStage: "transport-parsing",
        diagnostics: [{ code: "malformed_runtime_response", path: "stdout" }],
      },
    );
  }
  return {
    output: structuredOutput<Output>("anthropic", response.structured_output, "structured_output"),
    usage: accountOpenAIUsage(anthropicUsage(usage), undefined).usage,
    sessionId: response.session_id,
  };
}

export class AnthropicClaudeUserSessionAdapter<
  Input extends JsonValue = JsonValue,
  Output extends JsonValue = JsonValue,
> {
  readonly provider = "anthropic" as const;
  private readonly options: Required<
    Pick<UserSessionAdapterOptions, "command" | "maxOutputBytes" | "runner" | "timeoutMs">
  > &
    Pick<UserSessionAdapterOptions, "configuredModel" | "environment"> &
    Pick<AnthropicClaudeUserSessionAdapterOptions, "effort" | "localClaudeCategoryCaptureParent">;

  constructor(options: AnthropicClaudeUserSessionAdapterOptions) {
    const effort = resolveClaudeEffort(options.effort);
    this.options = {
      ...options,
      ...(effort === undefined ? {} : { effort }),
      runner: options.runner ?? runUserSessionProcess,
      command: options.command ?? "claude",
      timeoutMs: resolveUserSessionTimeout(this.provider, options.timeoutMs),
      maxOutputBytes: options.maxOutputBytes ?? defaultMaxOutputBytes,
    };
  }

  async execute(request: ModelRequest<Input>): Promise<ModelResponse<Output>> {
    assertExactModel(this.provider, this.options.configuredModel, request.model);
    assertDataExposureAllowed(this.provider, request.dataPolicy);
    const profileControls = resolveClaudeSessionProfileControls(
      this.options.configuredModel,
      request.model,
      // A session answers at its own effort, so a call that asks for more gets the profile's budget.
      request.minimumEffort === undefined ? request.maxOutputTokens : undefined,
      this.options.effort,
      () =>
        new ProviderAdapterError(
          this.provider,
          "invalid-request",
          "The selected model profile is invalid for this provider request.",
          { retryable: false },
        ),
    );
    const maxOutputTokens = resolveOutputTokenLimit(
      this.provider,
      profileControls?.maxOutputTokens ?? request.maxOutputTokens,
    );
    const legacyMaxThinkingTokens =
      profileControls === undefined ? resolveClaudeThinkingTokenLimit(maxOutputTokens) : undefined;
    const effort = profileControls === undefined ? this.options.effort : profileControls.effort;
    const startTime = Date.now();
    request.onProgress?.({ stage: "started", elapsedMs: 0 });

    try {
      return await withPrivateTemporaryDirectory(async (directory) => {
        const args = [
          "-p",
          "--safe-mode",
          "--tools",
          "",
          "--disallowedTools",
          "mcp__*",
          "--strict-mcp-config",
          "--mcp-config",
          '{"mcpServers":{}}',
          "--disable-slash-commands",
          "--prompt-suggestions",
          "false",
          "--no-chrome",
          "--no-session-persistence",
          "--permission-mode",
          "dontAsk",
          "--model",
          request.model.modelId,
          ...(effort === undefined ? [] : ["--effort", effort]),
          "--system-prompt",
          request.systemPrompt,
          "--output-format",
          "json",
          "--json-schema",
          JSON.stringify(request.outputSchema),
        ];
        const environment = sanitizedEnvironment(
          this.options.environment ?? process.env,
          profileControls === undefined
            ? anthropicControlledEnvironmentNames
            : [...anthropicControlledEnvironmentNames, ...anthropicProfileControlEnvironmentNames],
        );
        const result = await this.options.runner(this.options.command, args, {
          cwd: directory,
          env: {
            ...environment,
            CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "1",
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
            CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(maxOutputTokens),
            ...(profileControls === undefined
              ? {
                  MAX_THINKING_TOKENS: String(legacyMaxThinkingTokens),
                  ...(legacyMaxThinkingTokens === 0 ? { CLAUDE_CODE_DISABLE_THINKING: "1" } : {}),
                }
              : profileControls.thinking === undefined
                ? {}
                : {
                    MAX_THINKING_TOKENS:
                      profileControls.thinking.type === "enabled"
                        ? String(profileControls.thinking.budget_tokens)
                        : "0",
                  }),
            CLAUDE_CODE_MAX_RETRIES: "0",
            MAX_STRUCTURED_OUTPUT_RETRIES: "0",
          },
          stdin: JSON.stringify(request.input),
          timeoutMs: this.options.timeoutMs,
          maxOutputBytes: this.options.maxOutputBytes,
          ...(request.signal === undefined ? {} : { signal: request.signal }),
        });
        assertBoundedResult(this.provider, result, this.options.maxOutputBytes);
        if (result.exitCode !== 0) {
          const structuredError = parseClaudeStructuredError(result.stdout);
          if (structuredError !== undefined) {
            throw await mapClaudeStructuredErrorWithLocalCapture(
              structuredError,
              this.options.localClaudeCategoryCaptureParent,
            );
          }
        }
        resultOrError(this.provider, result);
        const parsed = await parseClaudeResult<Output>(
          result.stdout,
          this.options.localClaudeCategoryCaptureParent,
        );
        request.onProgress?.({
          stage: "completed",
          elapsedMs: Date.now() - startTime,
          tokensObserved: parsed.usage.totalTokens,
        });
        return {
          output: parsed.output,
          contextSnapshotId: request.contextSnapshotId,
          provider: this.provider,
          company: this.provider,
          route: "user-session",
          modelId: request.model.modelId,
          providerRequestId: parsed.sessionId,
          structuredOutputSha256: responseHash(parsed.output),
          usage: parsed.usage,
          cost: { estimatedUsd: null },
        };
      });
    } catch (error) {
      throw normalizeProcessError(this.provider, error);
    }
  }
}

const permittedCodexEventTypes = new Set([
  "thread.started",
  "turn.started",
  "item.started",
  "item.updated",
  "item.completed",
  "turn.completed",
]);

// Codex may report passive reasoning and todo-list lifecycle events before the
// final message. Accept them so normal generation can complete, but deliberately
// discard all passive item content. Tool-bearing, mutation, search, error, and
// unknown event/item types remain prohibited.
const permittedCodexItemTypes = new Set(["agent_message", "reasoning", "todo_list"]);

function parseCodexEvents(text: string): {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly threadId: string;
} {
  const lines = text.split(/\r?\n/u).filter((line) => line.trim() !== "");
  if (lines.length === 0) {
    throw new ProviderAdapterError(
      "openai",
      "invalid-response",
      "The user-session runtime returned no events.",
      {
        retryable: false,
        failureStage: "transport-parsing",
        diagnostics: [{ code: "missing_events", path: "stdout" }],
      },
    );
  }
  let threadId: string | undefined;
  let inputTokens: number | undefined;
  let outputTokens: number | undefined;
  for (const [index, line] of lines.entries()) {
    const event = parseJson<JsonValue>("openai", line, `stdout.${index}`) as {
      readonly type?: unknown;
      readonly thread_id?: unknown;
      readonly item?: unknown;
      readonly usage?: unknown;
    };
    if (typeof event.type !== "string") {
      throw new ProviderAdapterError(
        "openai",
        "invalid-response",
        "The user-session runtime returned a malformed event.",
        {
          retryable: false,
          failureStage: "transport-parsing",
          diagnostics: [{ code: "malformed_event", path: `stdout.${index}` }],
        },
      );
    }
    if (!permittedCodexEventTypes.has(event.type)) {
      throw new ProviderAdapterError(
        "openai",
        "invalid-response",
        "The user-session runtime reported a prohibited event.",
        {
          retryable: false,
          failureStage: "transport-parsing",
          diagnostics: [{ code: "prohibited_event", path: `stdout.${index}` }],
        },
      );
    }
    if (event.type === "thread.started") {
      if (typeof event.thread_id !== "string" || event.thread_id.trim() === "") {
        throw new ProviderAdapterError(
          "openai",
          "invalid-response",
          "The user-session runtime returned a malformed thread event.",
          { retryable: false, failureStage: "transport-parsing" },
        );
      }
      threadId = event.thread_id;
    }
    if (
      event.type === "item.started" ||
      event.type === "item.updated" ||
      event.type === "item.completed"
    ) {
      const item = event.item as { readonly type?: unknown } | undefined;
      if (typeof item?.type !== "string" || !permittedCodexItemTypes.has(item.type)) {
        throw new ProviderAdapterError(
          "openai",
          "invalid-response",
          "The user-session runtime reported a prohibited item.",
          {
            retryable: false,
            failureStage: "transport-parsing",
            diagnostics: [{ code: "prohibited_item", path: `stdout.${index}.item` }],
          },
        );
      }
    }
    if (event.type === "turn.completed") {
      const eventUsage = event.usage as
        | { readonly input_tokens?: unknown; readonly output_tokens?: unknown }
        | undefined;
      if (
        !validTokenCount(eventUsage?.input_tokens) ||
        !validTokenCount(eventUsage.output_tokens)
      ) {
        throw new ProviderAdapterError(
          "openai",
          "invalid-response",
          "The user-session runtime returned malformed usage.",
          {
            retryable: false,
            failureStage: "transport-parsing",
            diagnostics: [{ code: "malformed_usage", path: `stdout.${index}.usage` }],
          },
        );
      }
      inputTokens = eventUsage.input_tokens;
      outputTokens = eventUsage.output_tokens;
    }
  }
  if (threadId === undefined || inputTokens === undefined || outputTokens === undefined) {
    throw new ProviderAdapterError(
      "openai",
      "invalid-response",
      "The user-session runtime returned an incomplete event stream.",
      {
        retryable: false,
        failureStage: "transport-parsing",
        diagnostics: [{ code: "incomplete_events", path: "stdout" }],
      },
    );
  }
  return { inputTokens, outputTokens, threadId };
}

const codexConfigurationOverrides = [
  'approval_policy="never"',
  "features.shell_tool=false",
  "features.unified_exec=false",
  "features.multi_agent=false",
  "features.apps=false",
  "features.browser_use=false",
  "features.computer_use=false",
  "features.goals=false",
  "features.hooks=false",
  "features.image_generation=false",
  "apps._default.enabled=false",
  'web_search="disabled"',
] as const;

const codexCriticConfigurationOverrides = ['model_reasoning_effort="low"'] as const;

export class OpenAICodexUserSessionAdapter<
  Input extends JsonValue = JsonValue,
  Output extends JsonValue = JsonValue,
> {
  readonly provider = "openai" as const;
  private readonly options: Required<
    Pick<UserSessionAdapterOptions, "command" | "maxOutputBytes" | "runner" | "timeoutMs">
  > &
    Pick<UserSessionAdapterOptions, "configuredModel" | "environment">;

  constructor(options: UserSessionAdapterOptions) {
    this.options = {
      ...options,
      runner: options.runner ?? runUserSessionProcess,
      command: options.command ?? "codex",
      timeoutMs: resolveUserSessionTimeout(this.provider, options.timeoutMs),
      maxOutputBytes: options.maxOutputBytes ?? defaultMaxOutputBytes,
    };
  }

  async execute(request: ModelRequest<Input>): Promise<ModelResponse<Output>> {
    assertExactModel(this.provider, this.options.configuredModel, request.model);
    assertNoModelProfile(this.provider, this.options.configuredModel, request.model);
    assertDataExposureAllowed(this.provider, request.dataPolicy);
    const maxOutputTokens = resolveOutputTokenLimit(this.provider, request.maxOutputTokens);
    const startTime = Date.now();
    request.onProgress?.({ stage: "started", elapsedMs: 0 });

    try {
      return await withPrivateTemporaryDirectory(async (directory) => {
        const schemaPath = join(directory, "output-schema.json");
        const finalPath = join(directory, "final-output.json");
        await writeFile(schemaPath, JSON.stringify(request.outputSchema), { mode: 0o600 });
        await writeFile(finalPath, "", { mode: 0o600 });
        const args = [
          "exec",
          "-",
          "--json",
          "--output-schema",
          schemaPath,
          "--output-last-message",
          finalPath,
          "--ephemeral",
          "--ignore-user-config",
          "--ignore-rules",
          "--skip-git-repo-check",
          "--cd",
          directory,
          "--model",
          request.model.modelId,
          "--sandbox",
          "read-only",
          "--strict-config",
          ...(request.model.role === "critic"
            ? codexCriticConfigurationOverrides.flatMap((override) => ["--config", override])
            : []),
          ...codexConfigurationOverrides.flatMap((override) => ["--config", override]),
        ];
        const result = await this.options.runner(this.options.command, args, {
          cwd: directory,
          env: sanitizedEnvironment(
            this.options.environment ?? process.env,
            openAISecretEnvironmentNames,
          ),
          stdin: `System instructions:\n${request.systemPrompt}\n\nInput JSON:\n${JSON.stringify(request.input)}`,
          timeoutMs: this.options.timeoutMs,
          maxOutputBytes: this.options.maxOutputBytes,
          ...(request.signal === undefined ? {} : { signal: request.signal }),
        });
        assertBoundedResult(this.provider, result, this.options.maxOutputBytes);
        resultOrError(this.provider, result);
        const events = parseCodexEvents(result.stdout);
        const output = parseJson<Output>(
          this.provider,
          await readFile(finalPath, { encoding: "utf8" }),
          "output-last-message",
        );
        // Codex CLI currently exposes no pre-generation output-token cap. Enforce the
        // caller's budget from the observed usage and reject an oversized response.
        assertOutputWithinLimit(this.provider, events.outputTokens, maxOutputTokens);
        const totalTokens = events.inputTokens + events.outputTokens;
        request.onProgress?.({
          stage: "completed",
          elapsedMs: Date.now() - startTime,
          tokensObserved: totalTokens,
        });
        return {
          output,
          contextSnapshotId: request.contextSnapshotId,
          provider: this.provider,
          company: this.provider,
          route: "user-session",
          modelId: request.model.modelId,
          providerRequestId: events.threadId,
          structuredOutputSha256: responseHash(output),
          usage: {
            inputTokens: events.inputTokens,
            outputTokens: events.outputTokens,
            totalTokens,
          },
          cost: { estimatedUsd: null },
        };
      });
    } catch (error) {
      throw normalizeProcessError(this.provider, error);
    }
  }
}

async function probeUserSession(
  args: readonly string[],
  secretNames: readonly string[],
  defaults: { readonly command: string; readonly options: UserSessionProbeOptions },
): Promise<UserSessionLoginStatus> {
  const runner = defaults.options.runner ?? runUserSessionProcess;
  try {
    return await withPrivateTemporaryDirectory(async (directory) => {
      const result = await runner(defaults.options.command ?? defaults.command, args, {
        cwd: directory,
        env: sanitizedEnvironment(defaults.options.environment ?? process.env, secretNames),
        stdin: "",
        timeoutMs: defaults.options.timeoutMs ?? 10_000,
        maxOutputBytes: defaults.options.maxOutputBytes ?? 65_536,
      });
      return { available: true, authenticated: result.exitCode === 0 };
    });
  } catch (error) {
    if (error instanceof UserSessionProcessError && error.reason === "missing-runtime") {
      return { available: false, authenticated: false };
    }
    return { available: true, authenticated: false };
  }
}

export function probeAnthropicClaudeUserSession(
  options: UserSessionProbeOptions = {},
): Promise<UserSessionLoginStatus> {
  return probeUserSession(["auth", "status", "--json"], anthropicSecretEnvironmentNames, {
    command: "claude",
    options,
  });
}

export function probeOpenAICodexUserSession(
  options: UserSessionProbeOptions = {},
): Promise<UserSessionLoginStatus> {
  return probeUserSession(["login", "status"], openAISecretEnvironmentNames, {
    command: "codex",
    options,
  });
}
