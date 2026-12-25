import { t } from "@lingui/core/macro";
import { type ApiClient, ApiRequestError } from "./api-client.js";
import {
  authorizationUrl,
  codeChallenge,
  codeExchangeBody,
  createCodeVerifier,
  discoveryUrl,
  endSessionUrl,
  isExpectedState,
  needsRefresh,
  type ProviderEndpoints,
  parseDiscovery,
  parseStoredTokens,
  parseTokenResponse,
  randomValue,
  readAuthorizationResponse,
  refreshBody,
  revocationBody,
  type SignInTokens,
} from "./oidc-model.js";
import { createTokenStore, type KeyValueStorage } from "./token-store.js";

/** What the sign-in screen tells the person when a session ends or a sign-in fails. */
export const signInNotices = () =>
  ({
    expired: t`Your sign-in has expired. Sign in again.`,
    notMember: t`This account is not a member of an organisation yet. Ask your organisation's owner for an invite.`,
    refused: t`The identity provider did not sign you in. Try again.`,
    mismatch: t`This sign-in was not started from this tab. Sign in again.`,
    failed: t`Sign-in could not be completed. Try again.`,
    unreachable: t`Sign-in is briefly unavailable, usually for maintenance or an update. Try again in a few minutes.`,
  }) as const;

/** The session ended or a sign-in failed; `notice` says why, for the sign-in screen. */
export class SignInEndedError extends Error {
  readonly notice: string;

  constructor(notice: string, options?: ErrorOptions) {
    super(notice, options);
    this.name = "SignInEndedError";
    this.notice = notice;
  }
}

export interface OidcSessionOptions {
  readonly issuer: string;
  readonly clientId: string;
  /** The screen's own address, where the provider returns after signing in and out. */
  readonly redirectUri: string;
  readonly fetch: typeof fetch;
  readonly crypto: Pick<Crypto, "getRandomValues" | "subtle">;
  /** The tab's session storage; never local storage, so tokens end with the tab. */
  readonly storage: () => KeyValueStorage | undefined;
  /**
   * The browser's lasting storage, holding only a marker that this browser signed in before, so a
   * new tab can ask the provider whether its session is still open. Never tokens.
   */
  readonly lastingStorage?: () => KeyValueStorage | undefined;
  readonly now: () => number;
  /** The screen's language when the person signs in (`en`, `fr`), passed as `ui_locales`. */
  readonly uiLocale?: () => string | undefined;
  /** Waits between refresh attempts while the provider wakes; defaults to a timer. */
  readonly wait?: (ms: number) => Promise<void>;
  /**
   * Revokes the refresh token at the provider on sign-out (RFC 7009), for a host that keeps it
   * past a tab's life, such as a phone's secure storage. A revocation that fails is not retried.
   */
  readonly revokeOnSignOut?: boolean;
}

/** One tab's sign-in through the identity provider. */
export interface OidcSession {
  /** Whether tokens are stored, so the screen can open without signing in again. */
  isSignedIn(): boolean;
  /**
   * Asks the provider for its endpoints in the background, so a provider that sleeps when idle
   * starts waking before the person presses Sign in. A failure is ignored and retried by `begin`.
   */
  prepare(): void;
  /**
   * Whether a new tab should first ask the provider, without showing its page, if the person is
   * still signed in there: true only when no tokens are stored and this browser signed in before.
   */
  canResume(): boolean;
  /**
   * Starts an attempt and returns the provider's sign-in page to go to. `silent` asks the provider
   * to answer from its own session without showing a page; a refusal then ends quietly.
   * `again` asks for the whole sign-in, second step included, though the session is still live:
   * an operator's second step counts for a limited time, and this renews it.
   */
  begin(options?: { readonly silent?: boolean; readonly again?: boolean }): Promise<string>;
  /**
   * Finishes the attempt the provider answered at the screen's address with `search`. Resolves
   * `false` when `search` is no answer; throws {@link SignInEndedError} when the answer is refused.
   */
  complete(search: string): Promise<boolean>;
  /** A current access token, refreshed when it is about to expire. */
  accessToken(): Promise<string>;
  /**
   * Refreshes the access token. A refused grant ends the session; a provider that cannot answer is
   * retried a few times, then the call fails and the tokens stay.
   */
  refresh(): Promise<string>;
  /**
   * Ends the session in this tab and returns the provider's sign-out page, if it has one. A notice
   * is kept for the sign-in screen the provider returns to.
   */
  signOut(notice?: string): Promise<string | undefined>;
  /** Forgets the tokens without leaving the screen. */
  clear(): void;
  /** The notice a previous page left for the sign-in screen, read once. */
  takeNotice(): string | undefined;
}

/** The storage entry that holds the tokens. */
export const tokensKey = "draft-loop.sign-in";
const attemptKey = "draft-loop.sign-in-attempt";
const noticeKey = "draft-loop.sign-in-notice";
const signedInBeforeKey = "draft-loop.signed-in-before";

/**
 * Waits before each retry of a refresh the provider could not answer. The provider scales to zero
 * when idle, so the first refresh after a break can meet a cold start or a brief 5xx answer.
 */
const refreshRetryDelaysMs = [1_000, 3_000, 8_000] as const;

/** The token endpoint refused the grant: the session is over at the provider. */
class TokenRefusedError extends Error {}

/** The token endpoint could not be reached or failed on its side; the tokens may still be good. */
class TokenUnavailableError extends Error {}

/** Only an answer that refuses the grant itself ends a session; others may pass. */
const refusesGrant = (status: number) => status === 400 || status === 401;

interface Attempt {
  readonly state: string;
  readonly codeVerifier: string;
  /** Asked the provider without showing its page. */
  readonly silent?: true;
}

function parseAttempt(text: string | null): Attempt | undefined {
  if (text === null) return undefined;
  try {
    const value = JSON.parse(text) as Partial<Attempt>;
    return typeof value.state === "string" && typeof value.codeVerifier === "string"
      ? {
          state: value.state,
          codeVerifier: value.codeVerifier,
          ...(value.silent === true ? { silent: true as const } : {}),
        }
      : undefined;
  } catch {
    return undefined;
  }
}

export function createOidcSession(options: OidcSessionOptions): OidcSession {
  const tokenStore = createTokenStore(options.storage, tokensKey);
  const attemptStore = createTokenStore(options.storage, attemptKey);
  const noticeStore = createTokenStore(options.storage, noticeKey);
  const signedInBefore = createTokenStore(
    options.lastingStorage ?? (() => undefined),
    signedInBeforeKey,
  );
  let endpoints: Promise<ProviderEndpoints> | undefined;
  let refreshing: Promise<string> | undefined;
  let completing: { readonly search: string; readonly result: Promise<boolean> } | undefined;

  function providerEndpoints(): Promise<ProviderEndpoints> {
    if (endpoints === undefined) {
      const pending = (async () => {
        const response = await options.fetch(discoveryUrl(options.issuer), {
          headers: { accept: "application/json" },
        });
        if (!response.ok) throw new Error(t`Discovery answered ${response.status}.`);
        return parseDiscovery(await response.json(), options.issuer);
      })();
      endpoints = pending;
      // A failed discovery is retried next time rather than remembered.
      pending.catch(() => {
        if (endpoints === pending) endpoints = undefined;
      });
    }
    return endpoints;
  }

  const wait =
    options.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  async function requestTokens(body: URLSearchParams, previousRefreshToken?: string) {
    let response: Response;
    try {
      const { tokenEndpoint } = await providerEndpoints();
      response = await options.fetch(tokenEndpoint, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: body.toString(),
      });
    } catch (error) {
      throw new TokenUnavailableError(t`The token endpoint cannot be reached.`, { cause: error });
    }
    if (!response.ok) {
      const message = t`The token endpoint answered ${response.status}.`;
      throw refusesGrant(response.status)
        ? new TokenRefusedError(message)
        : new TokenUnavailableError(message);
    }
    const tokens = parseTokenResponse(await response.json(), options.now(), previousRefreshToken);
    tokenStore.write(JSON.stringify(tokens));
    return tokens;
  }

  const storedTokens = (): SignInTokens | undefined => parseStoredTokens(tokenStore.read());

  async function finish(search: string): Promise<boolean> {
    const answer = readAuthorizationResponse(search);
    if (answer === undefined) return false;
    const attempt = parseAttempt(attemptStore.read());
    // An attempt is answered once; a replayed address finds nothing to finish.
    attemptStore.clear();
    if (answer.kind === "error") {
      // The provider holds no session for a quiet attempt: the screen shows its usual sign-in, and
      // the next tab does not ask again.
      if (attempt?.silent === true) {
        signedInBefore.clear();
        return false;
      }
      throw new SignInEndedError(signInNotices().refused);
    }
    if (attempt === undefined || !isExpectedState(attempt.state, answer.state))
      throw new SignInEndedError(signInNotices().mismatch);
    try {
      await requestTokens(
        codeExchangeBody({
          clientId: options.clientId,
          code: answer.code,
          redirectUri: options.redirectUri,
          codeVerifier: attempt.codeVerifier,
        }),
      );
    } catch (error) {
      throw new SignInEndedError(signInNotices().failed, { cause: error });
    }
    signedInBefore.write("1");
    return true;
  }

  const session: OidcSession = {
    isSignedIn: () => storedTokens() !== undefined,

    prepare() {
      providerEndpoints().catch(() => {});
    },

    canResume: () => storedTokens() === undefined && signedInBefore.read() !== null,

    async begin(beginOptions) {
      const silent = beginOptions?.silent === true;
      let found: ProviderEndpoints;
      try {
        found = await providerEndpoints();
      } catch (error) {
        throw new SignInEndedError(signInNotices().unreachable, { cause: error });
      }
      const state = randomValue(options.crypto);
      const codeVerifier = createCodeVerifier(options.crypto);
      const challenge = await codeChallenge(options.crypto.subtle, codeVerifier);
      attemptStore.write(
        JSON.stringify({ state, codeVerifier, ...(silent ? { silent } : {}) } satisfies Attempt),
      );
      const uiLocale = options.uiLocale?.();
      return authorizationUrl(found.authorizationEndpoint, {
        clientId: options.clientId,
        redirectUri: options.redirectUri,
        state,
        codeChallenge: challenge,
        ...(uiLocale === undefined ? {} : { uiLocale }),
        ...(silent ? { prompt: "none" as const } : {}),
        ...(!silent && beginOptions?.again === true ? { prompt: "login" as const } : {}),
      });
    },

    complete(search) {
      // React may run the screen's start-up twice; the provider's code is exchanged only once.
      if (completing?.search !== search) completing = { search, result: finish(search) };
      return completing.result;
    },

    async accessToken() {
      const tokens = storedTokens();
      if (tokens === undefined) throw new SignInEndedError(signInNotices().expired);
      if (!needsRefresh(tokens, options.now())) return tokens.accessToken;
      if (tokens.refreshToken !== undefined) {
        try {
          return await session.refresh();
        } catch (error) {
          // A provider that cannot answer yet leaves the session as it was: the current token
          // serves until it expires, and the next call refreshes again.
          if (!(error instanceof SignInEndedError) && options.now() < tokens.expiresAt)
            return tokens.accessToken;
          throw error;
        }
      }
      if (options.now() < tokens.expiresAt) return tokens.accessToken;
      session.clear();
      throw new SignInEndedError(signInNotices().expired);
    },

    refresh() {
      if (refreshing === undefined) {
        const pending = (async () => {
          const refreshToken = storedTokens()?.refreshToken;
          if (refreshToken === undefined) {
            session.clear();
            throw new SignInEndedError(signInNotices().expired);
          }
          for (let attempt = 0; ; attempt += 1) {
            try {
              const tokens = await requestTokens(
                refreshBody({ clientId: options.clientId, refreshToken }),
                refreshToken,
              );
              return tokens.accessToken;
            } catch (error) {
              const delay = refreshRetryDelaysMs[attempt];
              if (error instanceof TokenUnavailableError && delay !== undefined) {
                await wait(delay);
                continue;
              }
              // Only a refused grant ends the session. A provider still unreachable after the
              // retries keeps the tokens, so the person is not signed out by an outage.
              if (error instanceof TokenUnavailableError)
                throw new Error(signInNotices().unreachable, { cause: error });
              session.clear();
              throw new SignInEndedError(signInNotices().expired, { cause: error });
            }
          }
        })();
        refreshing = pending;
        void pending.then(
          () => (refreshing = undefined),
          () => (refreshing = undefined),
        );
      }
      return refreshing;
    },

    async signOut(notice) {
      const refreshToken = storedTokens()?.refreshToken;
      session.clear();
      signedInBefore.clear();
      let found: ProviderEndpoints;
      try {
        found = await providerEndpoints();
      } catch {
        return undefined;
      }
      if (
        options.revokeOnSignOut === true &&
        refreshToken !== undefined &&
        found.revocationEndpoint !== undefined
      ) {
        try {
          await options.fetch(found.revocationEndpoint, {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: revocationBody({ clientId: options.clientId, refreshToken }).toString(),
          });
        } catch {
          // The tokens are already gone here; the provider ends the session when it expires.
        }
      }
      const url = endSessionUrl(found, options.clientId, options.redirectUri);
      if (url !== undefined && notice !== undefined) noticeStore.write(notice);
      return url;
    },

    clear() {
      tokenStore.clear();
      attemptStore.clear();
    },

    takeNotice() {
      const notice = noticeStore.read() ?? undefined;
      noticeStore.clear();
      return notice;
    },
  };
  return session;
}

/** How a signed-in client ends the session: `atProvider` also signs out at the provider. */
export type EndSession = (notice: string, atProvider: boolean) => void;

/** True for the API's answer to a verified sign-in that has no account yet (#2503). */
function isNoAccount(error: ApiRequestError): boolean {
  return error.status === 403 && error.code === "no_account";
}

/**
 * A client that sends the current access token, refreshes it once when the API refuses it, and
 * ends the session when it cannot: an expired sign-in returns to the sign-in screen, and an account
 * with no organisation is signed out at the provider so another account can sign in.
 */
export function signedInClient(
  session: OidcSession,
  createClient: (token: string) => ApiClient,
  onEnd: EndSession,
  /**
   * Called instead of ending the session when the sign-in has no account, so the screen can offer
   * beta sign-up with an invite code (#2503). Without it, such a person is signed out.
   */
  onNoAccount?: () => void,
  /** Called after a call the API answered, which proves the sign-in has an account. */
  onAccount?: () => void,
): ApiClient {
  const noAccount = () =>
    onNoAccount === undefined ? onEnd(signInNotices().notMember, true) : onNoAccount();
  async function currentToken(): Promise<string> {
    try {
      return await session.accessToken();
    } catch (error) {
      if (error instanceof SignInEndedError) onEnd(error.notice, false);
      throw error;
    }
  }

  async function attempt<T>(call: (client: ApiClient) => Promise<T>): Promise<T> {
    const answer = await attemptOnce(call);
    onAccount?.();
    return answer;
  }

  async function attemptOnce<T>(call: (client: ApiClient) => Promise<T>): Promise<T> {
    const token = await currentToken();
    try {
      return await call(createClient(token));
    } catch (error) {
      if (!(error instanceof ApiRequestError)) throw error;
      // Other 403 answers, such as a member's role or a sign-up refusal, are the route's own.
      if (isNoAccount(error)) {
        noAccount();
        throw error;
      }
      if (error.status === 403) throw error;
      if (error.status !== 401) throw error;
    }
    // The API refused the token before running the route, so one retry with a fresh one is safe.
    let fresh: string;
    try {
      fresh = await session.refresh();
    } catch (error) {
      if (error instanceof SignInEndedError) onEnd(error.notice, false);
      throw error;
    }
    try {
      return await call(createClient(fresh));
    } catch (error) {
      if (error instanceof ApiRequestError && isNoAccount(error)) noAccount();
      else if (error instanceof ApiRequestError && error.status === 401) {
        session.clear();
        onEnd(signInNotices().expired, false);
      }
      throw error;
    }
  }
  return {
    call: (operation, input) => attempt((client) => client.call(operation, input)),
    // The live interview's socket (#2393) carries the token in its subprotocol, so it opens only
    // once the session holds a current one; a socket the API refuses closes and Talk live ends.
    openSocket: async (path, input, protocol) => {
      const client = createClient(await currentToken());
      if (client.openSocket === undefined) throw new Error("This client cannot open sockets.");
      return await client.openSocket(path, input, protocol);
    },
  };
}
