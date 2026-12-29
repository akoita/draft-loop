import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { JWTVerifyGetKey } from "jose";

import { isAgentToken } from "./agent-token.js";
import { createApplicationsApi } from "./applications.js";
import { assistantCvOffered, createAssistantCvApi } from "./assistant-cv.js";
import {
  createWorkJournalApi,
  createWorkspaceApiCall,
  defaultServerUrl,
  defaultServerWorkspace,
  type WorkJournalApiConfig,
} from "./client.js";
import { createCreditsApi } from "./credits.js";
import { createDraftsApi } from "./drafts.js";
import { createFeedbackApi } from "./feedback.js";
import { createHelpApi } from "./help.js";
import { createMaterialApi } from "./material.js";
import { createOperatorFeedbackApi } from "./operator-feedback.js";
import { createProfileApi } from "./profile.js";
import { createProjectsApi } from "./projects.js";
import { remoteTokenChecker } from "./remote-token.js";
import { createReviewApi } from "./review.js";
import { createReviewDecisionsApi } from "./review-decisions.js";
import { createRunActionsApi } from "./run-actions.js";
import { registerRunCard } from "./run-card.js";
import { createRunsApi } from "./runs.js";
import { createWorkJournalMcpServer } from "./server.js";
import { createServiceNoticeApi } from "./service-notice.js";
import { missingToolScope } from "./tool-scopes.js";

/**
 * The remote transport (ADR 0011 D17, #2647): the same tools over Streamable HTTP on one URL,
 * for assistants that connect to an MCP server by address. Each request carries the caller's
 * own bearer credential. With OAuth sign-in, this process first checks the token was issued for
 * it (`remote-token.ts`, #3221), then forwards it to the API, which the token also names as an
 * audience. It keeps no token, no session and no candidate data, and the API alone decides what
 * the credential may do.
 */

/** The one path the tools answer on. */
export const remoteMcpPath = "/mcp";
export const defaultRemotePort = 8090;
/** A tool call is small; a larger body is refused before it is read whole. */
export const maximumRemoteBodyBytes = 1_048_576;

/** The agent scopes a connection may ask for, spelled as the API reads them from a token. */
export const remoteScopes = [
  "draftloop:journal",
  "draftloop:applications:read",
  "draftloop:jobs:write",
  "draftloop:drafts:read",
  "draftloop:runs:start",
  "draftloop:evidence:write",
  "draftloop:profile:suggest",
  "draftloop:review:read",
  "draftloop:review:decide",
] as const;
/**
 * Granted only when the person adds them: reading drafts, spending within a cap (#2658),
 * filing project cards (#2895), reading the profile to suggest updates (#3072), and reading a
 * run's review (#3406) and deciding its findings (#3410).
 */
const remoteOptInScopes: ReadonlySet<string> = new Set([
  "draftloop:drafts:read",
  "draftloop:runs:start",
  "draftloop:evidence:write",
  "draftloop:profile:suggest",
  "draftloop:review:read",
  "draftloop:review:decide",
]);
/** What a connection asks for unless the client names scopes. */
export const remoteDefaultScopes = remoteScopes.filter((scope) => !remoteOptInScopes.has(scope));

/** Where the protected resource metadata is served (RFC 9728). */
export const protectedResourcePath = "/.well-known/oauth-protected-resource";

/** OAuth sign-in (#2648): set on the hosted service, unset where callers hold agent tokens. */
export interface RemoteOAuthOptions {
  /** This server's MCP URL exactly as a person enters it in their assistant. */
  readonly resource: string;
  /** The identity provider's issuer, which signs people in and issues the tokens. */
  readonly issuer: string;
}

export interface RemoteMcpOptions {
  /** The Redakloop API the tools call. */
  readonly baseUrl: string;
  /** The workspace the tools act in; with `oauth`, the signed-in person's own instead. */
  readonly workspaceId: string;
  readonly oauth?: RemoteOAuthOptions;
  /** Offers the tools of a CV the candidate's assistant writes (#4385); off when unset. */
  readonly assistantCv?: boolean;
  readonly fetch?: typeof fetch;
  /** The issuer's signing keys; discovered from `oauth.issuer` when unset. Tests pass their own. */
  readonly tokenKeys?: JWTVerifyGetKey;
}

/** The address, workspace, port and bind address from the environment. */
export function remoteOptionsFromEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): RemoteMcpOptions & { readonly port: number; readonly host: string } {
  const port = Number(environment.DRAFT_LOOP_MCP_PORT ?? defaultRemotePort);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error("DRAFT_LOOP_MCP_PORT must be a port number.");
  }
  const resource = environment.DRAFT_LOOP_MCP_PUBLIC_URL?.trim() || undefined;
  const issuer = environment.DRAFT_LOOP_OIDC_ISSUER?.trim() || undefined;
  if ((resource === undefined) !== (issuer === undefined)) {
    throw new Error("Set DRAFT_LOOP_MCP_PUBLIC_URL and DRAFT_LOOP_OIDC_ISSUER together.");
  }
  for (const url of [resource, issuer]) {
    if (url !== undefined && !/^https:\/\/[^\s?#]+$/u.test(url)) {
      throw new Error("DRAFT_LOOP_MCP_PUBLIC_URL and DRAFT_LOOP_OIDC_ISSUER must be https URLs.");
    }
  }
  if (resource !== undefined && new URL(resource).pathname !== remoteMcpPath) {
    throw new Error(`DRAFT_LOOP_MCP_PUBLIC_URL must end with ${remoteMcpPath}.`);
  }
  return {
    baseUrl: environment.DRAFT_LOOP_SERVER_URL ?? defaultServerUrl,
    workspaceId: environment.DRAFT_LOOP_SERVER_WORKSPACE ?? defaultServerWorkspace,
    ...(resource === undefined || issuer === undefined ? {} : { oauth: { resource, issuer } }),
    assistantCv: assistantCvOffered(environment),
    port,
    // This computer only unless the operator binds it behind a TLS proxy on purpose.
    host: environment.DRAFT_LOOP_MCP_HOST ?? "127.0.0.1",
  };
}

/**
 * Whether a credential may be the operator's: the server's owner token, never an agent token.
 * A member's sign-in through OAuth is never the operator's, so the caller rules that out first.
 */
export function mayBeOperatorToken(token: string | undefined): boolean {
  return token !== undefined && token !== "" && !isAgentToken(token);
}

/**
 * Every tool, calling the API with one configuration. The operator's feedback tools (#2877) are
 * offered only when `operator` says the credential may be the operator's; the API still refuses
 * any other credential. `assistantCv` offers the two tools of a CV the assistant writes (#4385).
 */
export function createDraftLoopMcpServer(
  config: WorkJournalApiConfig,
  options: { readonly operator?: boolean; readonly assistantCv?: boolean } = {},
): McpServer {
  const call = createWorkspaceApiCall(config);
  const runs = createRunsApi(call);
  const server = createWorkJournalMcpServer(
    createWorkJournalApi(config),
    createApplicationsApi(call),
    createDraftsApi(call),
    runs,
    createMaterialApi(call),
    createFeedbackApi(call),
    createHelpApi(call),
    createProjectsApi(call),
    options.operator === true ? createOperatorFeedbackApi(config) : undefined,
    createServiceNoticeApi(config),
    createProfileApi(call),
    createReviewApi(call),
    createCreditsApi(call),
    createReviewDecisionsApi(call),
    createRunActionsApi(call),
    options.assistantCv === true ? createAssistantCvApi(call, runs) : undefined,
  );
  registerRunCard(server, config.baseUrl);
  return server;
}

function bearerToken(request: IncomingMessage): string | undefined {
  return /^Bearer ([^\s]+)$/u.exec(request.headers.authorization ?? "")?.[1];
}

function answer(
  response: ServerResponse,
  status: number,
  message: string,
  headers: Readonly<Record<string, string>> = {},
): void {
  response
    .writeHead(status, {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...headers,
    })
    .end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maximumRemoteBodyBytes) throw new RangeError("too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const unread = Symbol("unread");
const unreadable = Symbol("unreadable");

/** The JSON body, or `unreadable` once a `413` or `400` has answered. */
async function readBody(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<unknown | typeof unreadable> {
  try {
    return await readJson(request);
  } catch (error) {
    if (error instanceof RangeError) answer(response, 413, "The request is too large.");
    else answer(response, 400, "The request is not JSON.");
    return unreadable;
  }
}

/** The metadata an assistant reads to find where to sign the person in (RFC 9728). */
export function protectedResourceMetadata(oauth: RemoteOAuthOptions) {
  return {
    resource: oauth.resource,
    authorization_servers: [oauth.issuer],
    scopes_supported: [...remoteScopes],
    bearer_methods_supported: ["header"],
    resource_name: "Redakloop",
  };
}

/** The `401` challenge: where the metadata is, and which scopes to ask for by default. */
function challenge(oauth: RemoteOAuthOptions | undefined, error?: string): string {
  if (oauth === undefined) return "Bearer";
  const metadata = `${new URL(oauth.resource).origin}${protectedResourcePath}`;
  return [
    `Bearer resource_metadata="${metadata}"`,
    `scope="${remoteDefaultScopes.join(" ")}"`,
    ...(error === undefined ? [] : [`error="${error}"`]),
  ].join(", ");
}

/**
 * The `403` scope challenge (MCP authorization, scope challenge handling): the scopes already
 * granted plus the missing one, so signing in again keeps what the person granted before.
 */
function scopeChallenge(
  oauth: RemoteOAuthOptions,
  granted: readonly string[],
  missing: string,
): string {
  const known: ReadonlySet<string> = new Set(remoteScopes);
  const scopes = [...new Set([...granted.filter((scope) => known.has(scope)), missing])];
  return [
    `Bearer error="insufficient_scope"`,
    `scope="${scopes.join(" ")}"`,
    `resource_metadata="${new URL(oauth.resource).origin}${protectedResourcePath}"`,
    `error_description="This tool needs the ${missing} scope."`,
  ].join(", ");
}

type WorkspaceLookup =
  | { readonly outcome: "found"; readonly workspaceId: string }
  | { readonly outcome: "no_account" }
  | { readonly outcome: "refused"; readonly status: 401 | 403 | 502; readonly message: string };

/**
 * The signed-in person's workspace, asked of the API with their own token. It also proves the
 * token before any tool runs: a dead one answers `401` here, which is how an assistant knows
 * to refresh it. A person who reaches several workspaces gets the first by id.
 */
async function workspaceOf(options: RemoteMcpOptions, token: string): Promise<WorkspaceLookup> {
  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(
      `${options.baseUrl.replace(/\/+$/u, "")}/v1/workspaces`,
      { headers: { authorization: `Bearer ${token}` } },
    );
  } catch {
    return { outcome: "refused", status: 502, message: "Redakloop could not be reached." };
  }
  if (response.status === 401) {
    return { outcome: "refused", status: 401, message: "The sign-in has expired or is not valid." };
  }
  if (response.status === 403) {
    const refusal = (await response.json().catch(() => undefined)) as
      | { readonly error?: { readonly code?: unknown } }
      | undefined;
    if (refusal?.error?.code === "no_account") {
      return { outcome: "no_account" };
    }
    return {
      outcome: "refused",
      status: 403,
      message: "This account has no Redakloop workspace, or the connection was granted no scope.",
    };
  }
  const body = response.ok
    ? ((await response.json().catch(() => undefined)) as
        | { readonly workspaces?: readonly { readonly id?: unknown }[] }
        | undefined)
    : undefined;
  const id = body?.workspaces?.[0]?.id;
  if (typeof id !== "string") {
    return response.ok
      ? { outcome: "no_account" }
      : { outcome: "refused", status: 502, message: "Redakloop could not answer." };
  }
  return { outcome: "found", workspaceId: id };
}

/** What a tool call answers when the signed-in person has no Redakloop account yet. */
export const noAccountMessage =
  "You signed in, but this sign-in has no Redakloop account yet. Open https://redakloop.com, " +
  "sign in with the same account and finish creating your account, then ask again. If you " +
  "already use Redakloop with another sign-in, disconnect Redakloop in your assistant and " +
  "connect again with that one.";

/**
 * Answers each tool call in `body` with {@link noAccountMessage} as a tool error, and returns
 * whether it did; a body without a tool call is left to the server.
 */
function answerToolCallsWithoutAccount(response: ServerResponse, body: unknown): boolean {
  const messages = Array.isArray(body) ? body : [body];
  const isCall = (message: unknown) =>
    (message as { method?: unknown } | null)?.method === "tools/call";
  if (!messages.some(isCall)) return false;
  const answers = messages.flatMap((message): Record<string, unknown>[] => {
    const { id } = (message ?? {}) as { id?: unknown };
    if (id === undefined || id === null) return [];
    return isCall(message)
      ? [
          {
            jsonrpc: "2.0",
            id,
            result: { content: [{ type: "text", text: noAccountMessage }], isError: true },
          },
        ]
      : [
          {
            jsonrpc: "2.0",
            id,
            error: { code: -32600, message: noAccountMessage },
          },
        ];
  });
  response
    .writeHead(200, { "content-type": "application/json" })
    .end(JSON.stringify(Array.isArray(body) ? answers : answers[0]));
  return true;
}

/**
 * The HTTP handler: `POST /mcp` with a bearer credential runs one MCP exchange, stateless, with
 * a JSON answer. A request without a credential gets `401`, which is where a client starts
 * sign-in; the credential itself is never logged or kept.
 */
export function createRemoteMcpHandler(
  options: RemoteMcpOptions,
): (request: IncomingMessage, response: ServerResponse) => Promise<void> {
  const checkToken =
    options.oauth === undefined ? undefined : remoteTokenChecker(options.oauth, options.tokenKeys);
  return async (request, response) => {
    const path = (request.url ?? "").split("?")[0];
    if (path === "/healthz" && request.method === "GET") {
      response.writeHead(200, { "content-type": "application/json" }).end('{"status":"ok"}');
      return;
    }
    const { oauth } = options;
    if (
      oauth !== undefined &&
      request.method === "GET" &&
      (path === protectedResourcePath || path === `${protectedResourcePath}${remoteMcpPath}`)
    ) {
      response
        .writeHead(200, { "content-type": "application/json", "cache-control": "max-age=3600" })
        .end(JSON.stringify(protectedResourceMetadata(oauth)));
      return;
    }
    if (path !== remoteMcpPath) return answer(response, 404, "Not found.");
    if (request.method !== "POST") {
      return answer(response, 405, "Use POST: this server keeps no session.", { allow: "POST" });
    }
    const token = bearerToken(request);
    if (token === undefined) {
      return answer(response, 401, "A Redakloop credential is required.", {
        "www-authenticate": challenge(oauth),
      });
    }
    let { workspaceId } = options;
    let body: unknown = unread;
    if (oauth !== undefined && checkToken !== undefined) {
      let check: Awaited<ReturnType<typeof checkToken>>;
      try {
        check = await checkToken(token);
      } catch {
        return answer(response, 503, "The sign-in could not be checked. Try again shortly.", {
          "retry-after": "30",
        });
      }
      // A token issued for another server, or not current, never reaches the API.
      if (check.status === "refused") {
        return answer(response, 401, "The sign-in is not valid for this server.", {
          "www-authenticate": challenge(oauth, "invalid_token"),
        });
      }
      body = await readBody(request, response);
      if (body === unreadable) return;
      // A tool the connection holds no scope for: ask for it before anything runs (#3222).
      const missing = missingToolScope(body, check.scopes);
      if (missing !== undefined) {
        return answer(
          response,
          403,
          `This connection was not granted the ${missing} scope; sign in again to grant it.`,
          { "www-authenticate": scopeChallenge(oauth, check.scopes, missing) },
        );
      }
      const lookup = await workspaceOf(options, token);
      if (lookup.outcome === "no_account") {
        // Signed in, but sign-up was never finished. Refusing the exchange reads to an
        // assistant as a broken server, so the connection stays up and every tool call says
        // what to do instead; listing tools needs no workspace.
        if (answerToolCallsWithoutAccount(response, body)) return;
      } else if (lookup.outcome === "refused") {
        return answer(
          response,
          lookup.status,
          lookup.message,
          lookup.status === 401 ? { "www-authenticate": challenge(oauth, "invalid_token") } : {},
        );
      }
      if (lookup.outcome === "found") ({ workspaceId } = lookup);
    }
    if (body === unread) body = await readBody(request, response);
    if (body === unreadable) return;
    const server = createDraftLoopMcpServer(
      {
        baseUrl: options.baseUrl,
        workspaceId,
        token: async () => token,
        ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      },
      {
        operator: oauth === undefined && mayBeOperatorToken(token),
        assistantCv: options.assistantCv === true,
      },
    );
    // No session id generator: each request is its own exchange.
    const transport = new StreamableHTTPServerTransport({
      enableJsonResponse: true,
    });
    response.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(request, response, body);
  };
}

/** Starts the remote server and resolves once it listens. */
export async function serveRemoteMcp(
  options: RemoteMcpOptions & { readonly port: number; readonly host: string },
): Promise<Server> {
  const handle = createRemoteMcpHandler(options);
  const server = createServer((request, response) => {
    handle(request, response).catch(() => {
      if (!response.headersSent) answer(response, 500, "The server could not answer.");
      else response.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.host, resolve);
  });
  return server;
}
