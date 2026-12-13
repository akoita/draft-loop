import { t } from "@lingui/core/macro";
import type { ApiOperations, ApiSchemas } from "./api-types.generated.js";
import { recordApiFailure, recordApiPath } from "./feedback-context.js";
import { refusalText } from "./refusal-text.js";

export type ApiOperation = keyof ApiOperations;
export type ApiResponse<K extends ApiOperation> = ApiOperations[K]["response"];
export type ApiInput<K extends ApiOperation> = Omit<ApiOperations[K], "response">;
export type { ApiSchemas };

/** The numbers and names a refusal carries beside its code, such as a plan limit; never content. */
export type ApiErrorDetails = Pick<
  ApiSchemas["ApiError"]["error"],
  "role" | "tier" | "cap" | "limit" | "value" | "estimate" | "remaining"
>;

const detailKeys = ["role", "tier", "cap", "limit", "value", "estimate", "remaining"] as const;

/** An answer the API refused, with its content-free code and message (`ApiError`). */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  /** With a plan refusal, what it names: the tier, the cap, the limit, the estimate. */
  readonly details?: ApiErrorDetails;
  /** With `material_quarantined`, the stored screening results that hold the request. */
  readonly quarantined?: readonly ApiSchemas["QuarantinedMaterial"][];
  /** The names and numbers the code's text needs, such as the resource `not_found` is about. */
  readonly params?: Readonly<Record<string, string | number>>;

  constructor(
    status: number,
    code: string,
    message: string,
    quarantined?: readonly ApiSchemas["QuarantinedMaterial"][],
    details?: ApiErrorDetails,
    params?: Readonly<Record<string, string | number>>,
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    if (quarantined !== undefined) this.quarantined = quarantined;
    if (details !== undefined && Object.keys(details).length > 0) this.details = details;
    if (params !== undefined) this.params = params;
  }
}

export interface ApiClient {
  call<K extends ApiOperation>(operation: K, input: ApiInput<K>): Promise<ApiResponse<K>>;
  /**
   * Opens a WebSocket on a route the OpenAPI document does not list, such as the live interview.
   * A browser socket carries no headers, so the credential travels as a `bearer.` subprotocol.
   * The signed-in client opens it once it holds a current access token, so it may be pending.
   */
  openSocket?(path: string, input: CallInput, protocol: string): WebSocket | Promise<WebSocket>;
}

export interface ApiClientOptions {
  /** The owner token or sign-in access token, sent as the bearer credential on every call. */
  readonly token?: string;
  /** Where the API is; empty for the origin that served the screen. */
  readonly baseUrl?: string;
  readonly fetch?: typeof fetch;
  /**
   * The waits before each new try of a read that met a bare 5xx: Cloud Run's own answer while
   * an instance restarts or starts, never the API's JSON error. Defaults to one and three seconds.
   */
  readonly retryDelaysMs?: readonly number[];
}

/** Statuses Cloud Run answers itself while an instance restarts, starts or is overloaded. */
const restartStatuses = new Set([500, 502, 503, 504]);

/** True for an answer the API did not write: a 5xx without its JSON error body. */
function bareServerError(response: Response): boolean {
  const type = response.headers.get("content-type") ?? "";
  return restartStatuses.has(response.status) && !type.startsWith("application/json");
}

export interface CallInput {
  readonly path?: Readonly<Record<string, string>>;
  readonly query?: Readonly<Record<string, string | number | undefined>>;
  readonly header?: Readonly<Record<string, string>>;
  readonly body?: unknown;
  readonly contentType?: string;
}

/** Fills a route's `{name}` segments, encoding each value. */
export function operationUrl(path: string, input: CallInput): string {
  const filled = path.replace(/\{([^}]+)\}/g, (_, name: string) => {
    const value = input.path?.[name];
    if (value === undefined) throw new Error(t`The ${name} path parameter is missing.`);
    return encodeURIComponent(value);
  });
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(input.query ?? {}))
    if (value !== undefined) query.set(key, String(value));
  const search = query.toString();
  return search === "" ? filled : `${filled}?${search}`;
}

async function refusal(response: Response): Promise<ApiRequestError> {
  try {
    const body = (await response.json()) as ApiSchemas["ApiError"];
    return new ApiRequestError(
      response.status,
      body.error.code,
      body.error.message,
      body.error.quarantined,
      Object.fromEntries(
        detailKeys
          .filter((key) => body.error[key] !== undefined)
          .map((key) => [key, body.error[key]]),
      ),
      body.error.params,
    );
  } catch {
    return new ApiRequestError(
      response.status,
      "unreadable-error",
      t`The API answered ${response.status}.`,
      undefined,
      undefined,
      { status: response.status },
    );
  }
}

/** A client of the hosted API, typed by its OpenAPI document. */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  const baseUrl = options.baseUrl ?? "";
  const retryDelaysMs = options.retryDelaysMs ?? [1_000, 3_000];
  return {
    async call(operation, input) {
      const [method, path] = operation.split(" ") as [string, string];
      const request = input as CallInput;
      const headers: Record<string, string> = { ...request.header };
      // Only public routes, such as how to sign in, are called without a credential.
      if (options.token !== undefined) headers.authorization = `Bearer ${options.token}`;
      let body: Blob | string | undefined;
      if (request.body instanceof Blob) {
        body = request.body;
        headers["content-type"] = request.contentType ?? "application/octet-stream";
      } else if (request.body !== undefined) {
        body = JSON.stringify(request.body);
        headers["content-type"] = "application/json";
      }
      const url = `${baseUrl}${operationUrl(path, request)}`;
      const init = { method, headers, ...(body === undefined ? {} : { body }) };
      let response: Response;
      try {
        response = await fetchImpl(url, init);
        // Only a read is tried again: it changes nothing, so a second try cannot act twice.
        if (method === "GET") {
          for (const delay of retryDelaysMs) {
            if (!bareServerError(response)) break;
            await new Promise((resolve) => setTimeout(resolve, delay));
            response = await fetchImpl(url, init);
          }
        }
      } catch (error) {
        recordApiFailure({ code: "network", message: "The service did not answer." });
        throw error;
      }
      recordApiPath(request.path);
      if (!response.ok) {
        const refused = await refusal(response);
        // For a feedback note's context (#2875): the code, message and request id, no body.
        recordApiFailure({
          code: refused.code,
          message: refused.message,
          requestId: response.headers.get("x-request-id"),
        });
        throw refused;
      }
      const type = response.headers.get("content-type") ?? "";
      if (type.startsWith("application/json")) return (await response.json()) as never;
      return (await response.blob()) as never;
    },
    openSocket(path, input, protocol) {
      // A browser resolves a relative base against the page; a phone host always passes one.
      const page = (globalThis as { location?: { href: string } }).location?.href;
      const base = new URL(baseUrl === "" && page !== undefined ? page : baseUrl);
      const url = new URL(operationUrl(path, input), base);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      const protocols =
        options.token === undefined ? [protocol] : [protocol, `bearer.${options.token}`];
      return new WebSocket(url, protocols);
    },
  };
}

/** What to tell the owner about a failed call; the API's messages are written for them. */
export function describeError(error: unknown): string {
  if (error instanceof ApiRequestError) return refusalText(error);
  return t`Redakloop cannot be reached right now. If your internet connection works, this is a short update or maintenance: it comes back on its own within a few minutes, and your work is saved.`;
}
