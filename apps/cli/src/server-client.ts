import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { CliUserError } from "@draft-loop/application";

/** The `fetch` the server commands call; replaced in tests. */
export type ServerFetch = (input: string, init: RequestInit) => Promise<Response>;

export interface ServerConnection {
  /** The server's address, such as `http://127.0.0.1:8080`. */
  readonly baseUrl: string;
  /** The owner token or a signed-in user's bearer token. */
  readonly token: string;
  readonly fetch: ServerFetch;
}

export interface ServerResponse<Body> {
  readonly status: number;
  readonly body: Body;
}

/** A non-2xx answer from the server, with its status and the API's error code for callers. */
export class ServerAnswerError extends CliUserError {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

function serverError(status: number, body: unknown): ServerAnswerError {
  const error =
    typeof body === "object" && body !== null && "error" in body
      ? (body as { error?: { code?: unknown; message?: unknown } }).error
      : undefined;
  const code = typeof error?.code === "string" ? error.code : `http_${status}`;
  const message = typeof error?.message === "string" ? ` ${error.message}` : "";
  if (status === 401) {
    return new ServerAnswerError(
      "The server refused the token (401). Check --token-file or DRAFT_LOOP_SERVER_TOKEN.",
      status,
      code,
    );
  }
  return new ServerAnswerError(`The server answered ${status} (${code}).${message}`, status, code);
}

/**
 * One JSON or file request to the Redakloop server's HTTP API. Any answer other than 2xx becomes a
 * user error that names the status and the API's error code, never the request's content.
 */
export async function serverRequest<Body>(
  connection: ServerConnection,
  path: string,
  init: {
    readonly method: "GET" | "POST";
    readonly json?: unknown;
    readonly file?: { readonly bytes: Uint8Array; readonly mediaType: string };
  },
): Promise<ServerResponse<Body>> {
  const headers: Record<string, string> = { authorization: `Bearer ${connection.token}` };
  let body: BodyInit | undefined;
  if (init.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(init.json);
  } else if (init.file !== undefined) {
    headers["content-type"] = init.file.mediaType;
    body = new Blob([init.file.bytes as Uint8Array<ArrayBuffer>]);
  }
  let response: Response;
  try {
    response = await connection.fetch(new URL(path, connection.baseUrl).toString(), {
      method: init.method,
      headers,
      ...(body === undefined ? {} : { body }),
    });
  } catch {
    throw new CliUserError(
      `The server at ${connection.baseUrl} could not be reached. Is it running? Start it with \`draft-loop-server up\`.`,
    );
  }
  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  if (!response.ok) throw serverError(response.status, parsed);
  return { status: response.status, body: parsed as Body };
}

/** The workspace the owner token works in on a self-hosted server. */
export const ownerServerWorkspace = "owner";

export const defaultServerUrl = "http://127.0.0.1:8080";

export interface ServerDependencies {
  readonly fetch?: ServerFetch;
  readonly environment?: Readonly<Record<string, string | undefined>>;
}

export async function readServerToken(
  options: { readonly tokenFile?: string | undefined },
  environment: Readonly<Record<string, string | undefined>>,
): Promise<string> {
  const token =
    options.tokenFile === undefined
      ? environment.DRAFT_LOOP_SERVER_TOKEN
      : await readFile(resolve(options.tokenFile), "utf8").catch(() => {
          throw new CliUserError(`The token file ${options.tokenFile} could not be read.`);
        });
  const trimmed = token?.trim() ?? "";
  if (trimmed.length === 0) {
    throw new CliUserError(
      "No server token. Pass --token-file, or set DRAFT_LOOP_SERVER_TOKEN; `draft-loop-server token` prints the owner token.",
    );
  }
  return trimmed;
}
