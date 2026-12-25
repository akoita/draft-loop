import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Sign-in through the system browser (RFC 8252), where the person's saved passwords, passkeys and
 * identity provider sessions are. The server's page builds the provider's address and keeps the
 * PKCE verifier; the client only opens that address and hands back what the provider answered on
 * a loopback address of this computer. Without the verifier, the answer's code is worth nothing.
 */

export const signInReturnPath = "/sign-in";
export const signInTimeoutMs = 15 * 60_000;

export interface BrowserSignInOptions {
  openExternal(url: string): void;
  /** The page the browser shows once the provider has answered. */
  returnPage(): string;
  readonly timeoutMs?: number;
}

export interface BrowserSignIn {
  /** Where the provider returns: `http://127.0.0.1:<port>/sign-in`. */
  readonly redirectUri: string;
  /**
   * Opens the provider's sign-in page and resolves with the query it answered. A newer attempt,
   * the timeout or `close` rejects it.
   */
  signIn(url: string, issuerOrigin: string): Promise<string>;
  close(): void;
}

/** The attempt's state value, when `url` is a sign-in at the window's own provider. */
export function signInState(url: string, issuerOrigin: string, redirectUri: string): string {
  const target = new URL(url);
  const state = target.searchParams.get("state") ?? "";
  if (
    target.origin !== issuerOrigin ||
    target.username !== "" ||
    target.password !== "" ||
    target.searchParams.get("response_type") !== "code" ||
    target.searchParams.get("code_challenge_method") !== "S256" ||
    target.searchParams.get("redirect_uri") !== redirectUri ||
    state.length < 16
  )
    throw new Error("Refused: not a sign-in at this server's identity provider.");
  return state;
}

interface Pending {
  readonly state: string;
  resolve(search: string): void;
  reject(reason: Error): void;
}

export async function startBrowserSignIn(options: BrowserSignInOptions): Promise<BrowserSignIn> {
  let pending: Pending | undefined;
  let redirectUri = "";

  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const attempt = pending;
    if (
      request.method !== "GET" ||
      `http://${request.headers.host}${signInReturnPath}` !== redirectUri ||
      url.pathname !== signInReturnPath ||
      attempt === undefined ||
      url.searchParams.get("state") !== attempt.state
    ) {
      response.writeHead(404, { connection: "close" }).end();
      return;
    }
    response
      .writeHead(200, {
        "cache-control": "no-store",
        connection: "close",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
        "content-type": "text/html; charset=utf-8",
        "referrer-policy": "no-referrer",
      })
      .end(options.returnPage());
    attempt.resolve(url.search);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}${signInReturnPath}`;

  return {
    redirectUri,
    async signIn(url, issuerOrigin) {
      const state = signInState(url, issuerOrigin, redirectUri);
      pending?.reject(new Error("A newer sign-in replaced this one."));
      let timer: NodeJS.Timeout | undefined;
      let current: Pending | undefined;
      try {
        return await new Promise<string>((resolve, reject) => {
          current = { state, resolve, reject };
          pending = current;
          timer = setTimeout(
            () => reject(new Error("The sign-in was not finished in time.")),
            options.timeoutMs ?? signInTimeoutMs,
          );
          options.openExternal(url);
        });
      } finally {
        clearTimeout(timer);
        if (pending === current) pending = undefined;
      }
    },
    close() {
      pending?.reject(new Error("The client closed."));
      server.close();
      server.closeAllConnections();
    },
  };
}
