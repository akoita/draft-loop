import { readFile } from "node:fs/promises";
import type { WorkJournalNoteListItem } from "@draft-loop/schemas/work-journal";

import { defaultAgentTokenPath, readAgentTokenFile } from "./agent-token.js";

/**
 * The MCP server's HTTP client of the Redakloop API (ADR 0011 D17): the self-hosted stack with
 * an agent token that reaches only its scopes (#2160, #2438), the cloud with a signed-in token
 * later. It holds no domain logic and
 * never returns the token.
 */

export const defaultServerUrl = "http://127.0.0.1:8080";
export const defaultServerWorkspace = "owner";
export const signInCommand = "draft-loop-server token";

export interface WorkJournalApiConfig {
  readonly baseUrl: string;
  /** Read on each call, so a renewed token in its file is picked up without a restart. */
  readonly token: () => Promise<string | undefined>;
  readonly workspaceId: string;
  readonly fetch?: typeof fetch;
}

/**
 * The address, token and workspace from the host's environment. The token is read, in order, from
 * `DRAFT_LOOP_SERVER_TOKEN_FILE`, the agent token `init` saved, then `DRAFT_LOOP_SERVER_TOKEN`,
 * which an older setup holds the owner token in and which keeps working.
 */
export function configFromEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
  agentTokenPath: string = defaultAgentTokenPath(environment),
): WorkJournalApiConfig {
  const tokenFile = environment.DRAFT_LOOP_SERVER_TOKEN_FILE;
  return {
    baseUrl: environment.DRAFT_LOOP_SERVER_URL ?? defaultServerUrl,
    workspaceId: environment.DRAFT_LOOP_SERVER_WORKSPACE ?? defaultServerWorkspace,
    token: async () => {
      if (tokenFile !== undefined && tokenFile !== "") {
        const text = await readFile(tokenFile, "utf8").catch(() => undefined);
        return text?.trim() || undefined;
      }
      return (
        (await readAgentTokenFile(agentTokenPath)) ??
        (environment.DRAFT_LOOP_SERVER_TOKEN?.trim() || undefined)
      );
    },
  };
}

/**
 * HTTP statuses a later retry can get past (#2263): a timeout, a rate limit, or the server or a
 * proxy in front of it being unavailable. Validation, permission and not-found never pass on retry.
 */
const retryableStatuses: ReadonlySet<number> = new Set([408, 425, 429, 500, 502, 503, 504]);

/** Whether the same call may succeed later, from the HTTP status it got. */
export function isRetryableStatus(status: number): boolean {
  return retryableStatuses.has(status);
}

/** A refusal the agent can repeat: the API's content-free code and one sentence. */
export class WorkJournalApiError extends Error {
  readonly code: string;
  readonly fields: readonly string[];
  /** Whether the same call may succeed if the agent tries again later. */
  readonly retryable: boolean;

  constructor(code: string, message: string, fields: readonly string[] = [], retryable = false) {
    super(message);
    this.name = "WorkJournalApiError";
    this.code = code;
    this.fields = fields;
    this.retryable = retryable;
  }
}

const notSignedIn = () =>
  new WorkJournalApiError(
    "not_signed_in",
    `Redakloop has no valid token for this server; run \`redakloop-mcp init\` again with the owner token that \`${signInCommand}\` prints.`,
  );

export interface RecordWorkResult {
  readonly note_id?: string;
  readonly status: "pending" | "amended" | "duplicate" | "previously_discarded" | "validated";
  readonly duplicate_of?: string;
  readonly possible_duplicate_of: readonly string[];
  readonly screening?: "clear" | "flagged" | "unscreened";
  readonly review_url?: string;
  readonly message: string;
}

export interface ListWorkQuery {
  readonly project?: string | undefined;
  readonly since?: string | undefined;
  readonly status?: WorkJournalNoteListItem["status"] | undefined;
  readonly limit?: number | undefined;
}

export interface ListWorkResult {
  readonly notes: readonly WorkJournalNoteListItem[];
  /** With a project: the repositories of that name Redakloop reads itself, as `owner/name`. */
  readonly repositories_read: readonly string[];
}

export interface WorkJournalApi {
  record(note: unknown, idempotencyKey?: string): Promise<RecordWorkResult>;
  list(query: ListWorkQuery): Promise<ListWorkResult>;
}

interface ErrorBody {
  readonly error?: {
    readonly code?: unknown;
    readonly message?: unknown;
    readonly issues?: readonly { readonly path?: unknown }[];
  };
}

/**
 * Calls the API under the configured workspace, `path` starting with `/`; refusals throw. The
 * answer is parsed JSON, or the body's text when `as` is `text`, as for an exported document.
 */
export type WorkspaceApiCall = (
  path: string,
  init: RequestInit,
  as?: "json" | "text",
) => Promise<unknown>;

/**
 * One authenticated call under `/v1/workspaces/{workspace}`: the token read on each call, a
 * refusal turned into a `WorkJournalApiError` with its code and whether a retry can help.
 */
export function createWorkspaceApiCall(config: WorkJournalApiConfig): WorkspaceApiCall {
  const fetcher = config.fetch ?? fetch;
  const base = `${config.baseUrl.replace(/\/+$/u, "")}/v1/workspaces/${encodeURIComponent(config.workspaceId)}`;

  return async (path, init, as = "json") => {
    const token = await config.token();
    if (token === undefined) throw notSignedIn();
    let response: Response;
    try {
      response = await fetcher(`${base}${path}`, {
        ...init,
        headers: { ...init.headers, authorization: `Bearer ${token}` },
      });
    } catch {
      throw new WorkJournalApiError(
        "server_unreachable",
        "The Redakloop server did not answer; start it with `draft-loop-server up`.",
        [],
        true,
      );
    }
    if (response.ok && as === "text") return await response.text();
    const body = (await response.json().catch(() => ({}))) as unknown;
    if (response.status === 401) throw notSignedIn();
    if (!response.ok) {
      const error = (body as ErrorBody).error;
      throw new WorkJournalApiError(
        typeof error?.code === "string" ? error.code : `http_${response.status}`,
        typeof error?.message === "string"
          ? error.message
          : "The Redakloop server refused the call.",
        (error?.issues ?? []).flatMap((issue) =>
          typeof issue.path === "string" ? [issue.path] : [],
        ),
        isRetryableStatus(response.status),
      );
    }
    return body;
  };
}

export function createWorkJournalApi(config: WorkJournalApiConfig): WorkJournalApi {
  const workspaceCall = createWorkspaceApiCall(config);
  const call: WorkspaceApiCall = (path, init) => workspaceCall(`/work-journal${path}`, init);

  return {
    record: async (note, idempotencyKey) =>
      (await call("/notes", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(idempotencyKey === undefined ? {} : { "idempotency-key": idempotencyKey }),
        },
        body: JSON.stringify(note),
      })) as RecordWorkResult,
    list: async (query) => {
      const parameters = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) parameters.set(key, String(value));
      }
      const suffix = parameters.size === 0 ? "" : `?${parameters.toString()}`;
      const body = (await call(`/notes${suffix}`, { method: "GET" })) as {
        readonly notes?: readonly WorkJournalNoteListItem[];
        readonly repositories_read?: readonly string[];
      };
      return { notes: body.notes ?? [], repositories_read: body.repositories_read ?? [] };
    },
  };
}
