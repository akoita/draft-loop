import { describe, expect, it } from "vitest";

import { type ApiClient, ApiRequestError } from "./api-client.js";
import {
  createOidcSession,
  type OidcSession,
  SignInEndedError,
  signedInClient,
  signInNotices,
} from "./oidc-session.js";

const issuer = "https://id.example.test/realms/draft-loop";
const screen = "https://draftloop.example.test/";
const start = Date.UTC(2026, 9, 24, 12);

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, value),
  };
}

interface TokenCall {
  readonly body: Record<string, string>;
  readonly headers: Record<string, string>;
}

/** A synthetic provider: its discovery document and a token endpoint that answers in turn. */
function provider(answers: Array<Response | (() => Response)>) {
  const tokenCalls: TokenCall[] = [];
  const revocations: Array<Record<string, string>> = [];
  let discoveries = 0;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === `${issuer}/.well-known/openid-configuration`) {
      discoveries += 1;
      return Response.json({
        issuer,
        authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
        token_endpoint: `${issuer}/protocol/openid-connect/token`,
        end_session_endpoint: `${issuer}/protocol/openid-connect/logout`,
        revocation_endpoint: `${issuer}/protocol/openid-connect/revoke`,
      });
    }
    if (url === `${issuer}/protocol/openid-connect/revoke`) {
      revocations.push(Object.fromEntries(new URLSearchParams(String(init?.body))));
      return new Response(null, { status: 200 });
    }
    if (url === `${issuer}/protocol/openid-connect/token`) {
      tokenCalls.push({
        body: Object.fromEntries(new URLSearchParams(String(init?.body))),
        headers: init?.headers as Record<string, string>,
      });
      const answer = answers.shift();
      if (answer === undefined) throw new Error("No token answer is left.");
      return typeof answer === "function" ? answer() : answer;
    }
    throw new Error(`Unexpected fetch of ${url}.`);
  };
  return {
    fetch,
    tokenCalls,
    revocations,
    discoveries: () => discoveries,
  };
}

function setup(answers: Array<Response | (() => Response)> = [], revokeOnSignOut = false) {
  const storage = memoryStorage();
  const lasting = memoryStorage();
  const stub = provider(answers);
  const clock = { now: start };
  const make = () =>
    createOidcSession({
      issuer,
      clientId: "draft-loop-web",
      redirectUri: screen,
      fetch: stub.fetch,
      crypto: globalThis.crypto,
      storage: () => storage,
      lastingStorage: () => lasting,
      now: () => clock.now,
      wait: async (ms) => void waits.push(ms),
      ...(revokeOnSignOut ? { revokeOnSignOut } : {}),
    });
  const waits: number[] = [];
  return { storage, lasting, stub, clock, waits, session: make(), make };
}

const tokens = (access: string, refresh?: string, expiresIn = 300) =>
  Response.json({
    access_token: access,
    token_type: "Bearer",
    expires_in: expiresIn,
    ...(refresh === undefined ? {} : { refresh_token: refresh }),
  });

async function signIn(context: ReturnType<typeof setup>): Promise<OidcSession> {
  const url = new URL(await context.session.begin());
  // The provider returns to the screen, a new page with a new session object.
  const returned = context.make();
  await returned.complete(`?code=code-1&state=${url.searchParams.get("state")}`);
  return returned;
}

describe("sign-in through the identity provider", () => {
  it("sends the person to the provider with a fresh state and an S256 challenge", async () => {
    const context = setup();

    const url = new URL(await context.session.begin());

    expect(url.searchParams.get("redirect_uri")).toBe(screen);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(url.searchParams.get("state")).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(context.storage.getItem("draft-loop.sign-in")).toBeNull();
  });

  it("exchanges the returned code with the verifier and keeps the tokens in session storage", async () => {
    const context = setup([tokens("access-1", "refresh-1")]);

    const session = await signIn(context);

    const [call] = context.stub.tokenCalls;
    expect(call?.headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(call?.body).toMatchObject({
      grant_type: "authorization_code",
      client_id: "draft-loop-web",
      code: "code-1",
      redirect_uri: screen,
    });
    expect(call?.body.code_verifier).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(session.isSignedIn()).toBe(true);
    expect(await session.accessToken()).toBe("access-1");
    expect(JSON.parse(context.storage.getItem("draft-loop.sign-in") ?? "")).toEqual({
      accessToken: "access-1",
      refreshToken: "refresh-1",
      expiresAt: start + 300_000,
    });
  });

  it("exchanges a code once when the screen starts twice", async () => {
    const context = setup([tokens("access-1", "refresh-1")]);
    const state = new URL(await context.session.begin()).searchParams.get("state");
    const returned = context.make();

    const search = `?code=code-1&state=${state}`;
    await Promise.all([returned.complete(search), returned.complete(search)]);

    expect(context.stub.tokenCalls).toHaveLength(1);
  });

  it("refuses an answer whose state this tab did not send", async () => {
    const context = setup([tokens("access-1")]);
    await context.session.begin();

    await expect(context.make().complete("?code=code-1&state=forged")).rejects.toEqual(
      new SignInEndedError(signInNotices().mismatch),
    );
    expect(context.stub.tokenCalls).toHaveLength(0);
  });

  it("says when the provider did not sign the person in", async () => {
    const context = setup();
    await context.session.begin();

    await expect(context.make().complete("?error=access_denied&state=x")).rejects.toMatchObject({
      notice: signInNotices().refused,
    });
  });

  it("reports an unreachable provider when sign-in starts", async () => {
    const session = createOidcSession({
      issuer,
      clientId: "draft-loop-web",
      redirectUri: screen,
      fetch: async () => {
        throw new TypeError("offline");
      },
      crypto: globalThis.crypto,
      storage: () => undefined,
      now: () => start,
    });

    await expect(session.begin()).rejects.toMatchObject({ notice: signInNotices().unreachable });
  });

  it("wakes the provider before Sign in and reuses that answer when sign-in starts", async () => {
    const context = setup();

    context.session.prepare();
    await context.session.begin();

    expect(context.stub.discoveries()).toBe(1);
  });

  it("ignores a failed early wake and asks again when sign-in starts", async () => {
    let calls = 0;
    const stub = provider([]);
    const session = createOidcSession({
      issuer,
      clientId: "draft-loop-web",
      redirectUri: screen,
      fetch: async (input, init) => {
        calls += 1;
        if (calls === 1) throw new TypeError("still waking");
        return stub.fetch(input, init);
      },
      crypto: globalThis.crypto,
      storage: () => undefined,
      now: () => start,
    });

    session.prepare();
    await new Promise((resolve) => setTimeout(resolve, 0));

    await expect(session.begin()).resolves.toContain("/protocol/openid-connect/auth");
    expect(calls).toBe(2);
  });
});

describe("a new tab of a browser that signed in before", () => {
  it("does not ask the provider for a browser that never signed in", () => {
    expect(setup().session.canResume()).toBe(false);
  });

  it("asks the provider quietly and signs in from its session", async () => {
    const context = setup([tokens("access-1", "refresh-1"), tokens("access-2", "refresh-2")]);
    await signIn(context);
    // A new tab: its session storage is empty, the browser's lasting marker stays.
    context.storage.clear();
    const tab = context.make();
    expect(tab.canResume()).toBe(true);

    const url = new URL(await tab.begin({ silent: true }));
    expect(url.searchParams.get("prompt")).toBe("none");
    const returned = context.make();

    expect(await returned.complete(`?code=code-2&state=${url.searchParams.get("state")}`)).toBe(
      true,
    );
    expect(await returned.accessToken()).toBe("access-2");
    expect(context.lasting.getItem("draft-loop.signed-in-before")).toBe("1");
  });

  it("asks for the whole sign-in again to renew an operator's second step", async () => {
    const context = setup([tokens("access-1", "refresh-1"), tokens("access-2", "refresh-2")]);
    await signIn(context);
    const session = context.make();

    const url = new URL(await session.begin({ again: true }));
    expect(url.searchParams.get("prompt")).toBe("login");
    const returned = context.make();

    expect(await returned.complete(`?code=code-2&state=${url.searchParams.get("state")}`)).toBe(
      true,
    );
    expect(await returned.accessToken()).toBe("access-2");
    expect(new URL(await session.begin()).searchParams.get("prompt")).toBeNull();
  });

  it("ends quietly when the provider holds no session, and does not ask the next tab", async () => {
    const context = setup([tokens("access-1", "refresh-1")]);
    await signIn(context);
    context.storage.clear();
    const url = new URL(await context.make().begin({ silent: true }));

    const returned = context.make();
    expect(
      await returned.complete(`?error=login_required&state=${url.searchParams.get("state")}`),
    ).toBe(false);
    expect(returned.takeNotice()).toBeUndefined();
    expect(returned.canResume()).toBe(false);
  });

  it("keeps no tokens in lasting storage, and forgets the marker on sign-out", async () => {
    const context = setup([tokens("access-1", "refresh-1")]);
    const session = await signIn(context);
    expect(context.lasting.length).toBe(1);

    await session.signOut();

    expect(context.lasting.length).toBe(0);
  });
});

describe("refresh", () => {
  it("refreshes the access token before it expires", async () => {
    const context = setup([tokens("access-1", "refresh-1"), tokens("access-2")]);
    const session = await signIn(context);

    context.clock.now = start + 280_000;

    expect(await session.accessToken()).toBe("access-2");
    expect(context.stub.tokenCalls[1]?.body).toEqual({
      grant_type: "refresh_token",
      client_id: "draft-loop-web",
      refresh_token: "refresh-1",
    });
    expect(JSON.parse(context.storage.getItem("draft-loop.sign-in") ?? "")).toMatchObject({
      accessToken: "access-2",
      refreshToken: "refresh-1",
    });
  });

  it("ends the session when the refresh is refused", async () => {
    const context = setup([tokens("access-1", "refresh-1"), new Response("{}", { status: 400 })]);
    const session = await signIn(context);

    await expect(session.refresh()).rejects.toMatchObject({ notice: signInNotices().expired });
    expect(session.isSignedIn()).toBe(false);
  });

  it("retries while a sleeping provider wakes, and keeps the session", async () => {
    const context = setup([
      tokens("access-1", "refresh-1"),
      new Response("", { status: 503 }),
      () => {
        throw new TypeError("Failed to fetch");
      },
      tokens("access-2", "refresh-2"),
    ]);
    const session = await signIn(context);

    expect(await session.refresh()).toBe("access-2");
    expect(context.waits).toEqual([1_000, 3_000]);
    expect(session.isSignedIn()).toBe(true);
  });

  it("keeps the tokens when the provider stays unreachable", async () => {
    const unavailable = () => new Response("", { status: 503 });
    const context = setup([
      tokens("access-1", "refresh-1"),
      unavailable,
      unavailable,
      unavailable,
      unavailable,
    ]);
    const session = await signIn(context);

    const failure = await session.refresh().catch((error: unknown) => error);

    expect(failure).not.toBeInstanceOf(SignInEndedError);
    expect(failure).toMatchObject({ message: signInNotices().unreachable });
    expect(session.isSignedIn()).toBe(true);
  });

  it("serves the current token while the provider cannot refresh it", async () => {
    const unavailable = () => new Response("", { status: 502 });
    const context = setup([
      tokens("access-1", "refresh-1"),
      unavailable,
      unavailable,
      unavailable,
      unavailable,
    ]);
    const session = await signIn(context);
    context.clock.now = start + 280_000;

    expect(await session.accessToken()).toBe("access-1");
    expect(session.isSignedIn()).toBe(true);
  });
});

describe("signed-in client", () => {
  function api(answers: Array<"ok" | 401 | 403 | "no_account">) {
    const seen: string[] = [];
    const createClient = (token: string): ApiClient => ({
      call: async () => {
        seen.push(token);
        const answer = answers.shift();
        if (answer === "ok") return { status: "ok" } as never;
        if (answer === "no_account") throw new ApiRequestError(403, "no_account", "No account.");
        throw new ApiRequestError(answer ?? 500, "refused", "Refused.");
      },
    });
    return { seen, createClient };
  }

  it("refreshes once and retries when the API refuses the access token", async () => {
    const context = setup([tokens("access-1", "refresh-1"), tokens("access-2")]);
    const session = await signIn(context);
    const ended: unknown[] = [];
    const stub = api([401, "ok"]);

    const client = signedInClient(session, stub.createClient, (...args) => ended.push(args));

    expect(await client.call("GET /v1/health", {})).toEqual({ status: "ok" });
    expect(stub.seen).toEqual(["access-1", "access-2"]);
    expect(ended).toEqual([]);
  });

  it("reports an account only once the API answers a call", async () => {
    const context = setup([tokens("access-1", "refresh-1")]);
    const session = await signIn(context);
    let accounts = 0;
    const client = signedInClient(
      session,
      api(["no_account", "ok"]).createClient,
      () => {},
      () => {},
      () => accounts++,
    );

    await expect(client.call("GET /v1/health", {})).rejects.toMatchObject({ status: 403 });
    expect(accounts).toBe(0);
    await client.call("GET /v1/health", {});
    expect(accounts).toBe(1);
  });

  it("opens the live socket with a current access token (#2393)", async () => {
    const context = setup([tokens("access-1", "refresh-1")]);
    const session = await signIn(context);
    const opened: string[] = [];
    const socket = {} as WebSocket;
    const client = signedInClient(
      session,
      (token) => ({
        call: async () => ({}) as never,
        openSocket: (path) => {
          opened.push(`${path} ${token}`);
          return socket;
        },
      }),
      () => {},
    );

    expect(await client.openSocket?.("/live", {} as never, "draft-loop.live")).toBe(socket);
    expect(opened).toEqual(["/live access-1"]);
  });

  it("returns to sign-in when the refreshed token is refused too", async () => {
    const context = setup([tokens("access-1", "refresh-1"), tokens("access-2")]);
    const session = await signIn(context);
    const ended: unknown[] = [];
    const client = signedInClient(session, api([401, 401]).createClient, (...args) =>
      ended.push(args),
    );

    await expect(client.call("GET /v1/health", {})).rejects.toMatchObject({ status: 401 });
    expect(ended).toEqual([[signInNotices().expired, false]]);
    expect(session.isSignedIn()).toBe(false);
  });

  it("returns to sign-in when the refresh fails", async () => {
    const context = setup([tokens("access-1", "refresh-1"), new Response("{}", { status: 400 })]);
    const session = await signIn(context);
    const ended: unknown[] = [];
    const client = signedInClient(session, api([401]).createClient, (...args) => ended.push(args));

    await expect(client.call("GET /v1/health", {})).rejects.toBeInstanceOf(SignInEndedError);
    expect(ended).toEqual([[signInNotices().expired, false]]);
  });

  it("signs a person who is not a member out at the provider", async () => {
    const context = setup([tokens("access-1", "refresh-1")]);
    const session = await signIn(context);
    const ended: unknown[] = [];
    const client = signedInClient(session, api(["no_account"]).createClient, (...args) =>
      ended.push(args),
    );

    await expect(client.call("GET /v1/health", {})).rejects.toMatchObject({ status: 403 });
    expect(ended).toEqual([[signInNotices().notMember, true]]);
  });

  it("offers sign-up instead when the screen handles an account-less sign-in (#2503)", async () => {
    const context = setup([tokens("access-1", "refresh-1")]);
    const session = await signIn(context);
    const ended: unknown[] = [];
    let offered = 0;
    const client = signedInClient(
      session,
      api(["no_account"]).createClient,
      (...args) => ended.push(args),
      () => {
        offered += 1;
      },
    );

    await expect(client.call("GET /v1/health", {})).rejects.toMatchObject({ code: "no_account" });
    expect(offered).toBe(1);
    expect(ended).toEqual([]);
    expect(session.isSignedIn()).toBe(true);
  });

  it("leaves another refusal to the route, keeping the session", async () => {
    const context = setup([tokens("access-1", "refresh-1")]);
    const session = await signIn(context);
    const ended: unknown[] = [];
    const client = signedInClient(session, api([403]).createClient, (...args) => ended.push(args));

    await expect(client.call("GET /v1/health", {})).rejects.toMatchObject({ status: 403 });
    expect(ended).toEqual([]);
  });
});

describe("sign-out", () => {
  it("forgets the tokens and returns to the screen through the provider", async () => {
    const context = setup([tokens("access-1", "refresh-1")]);
    const session = await signIn(context);

    const url = new URL((await session.signOut(signInNotices().notMember)) ?? "");

    expect(`${url.origin}${url.pathname}`).toBe(`${issuer}/protocol/openid-connect/logout`);
    expect(url.searchParams.get("post_logout_redirect_uri")).toBe(screen);
    expect(session.isSignedIn()).toBe(false);
    // The screen the provider returns to shows why, once.
    const next = context.make();
    expect(next.takeNotice()).toBe(signInNotices().notMember);
    expect(next.takeNotice()).toBeUndefined();
  });

  it("revokes the refresh token at the provider for a host that keeps it (#3359)", async () => {
    const context = setup([tokens("access-1", "refresh-1")], true);
    const session = await signIn(context);

    await session.signOut();

    expect(context.stub.revocations).toEqual([
      { client_id: "draft-loop-web", token: "refresh-1", token_type_hint: "refresh_token" },
    ]);
    expect(session.isSignedIn()).toBe(false);
  });

  it("revokes nothing unless the host asks", async () => {
    const context = setup([tokens("access-1", "refresh-1")]);
    await (await signIn(context)).signOut();

    expect(context.stub.revocations).toEqual([]);
  });

  it("only forgets the tokens when the provider cannot be reached", async () => {
    const session = createOidcSession({
      issuer,
      clientId: "draft-loop-web",
      redirectUri: screen,
      fetch: async () => new Response("", { status: 503 }),
      crypto: globalThis.crypto,
      storage: () => undefined,
      now: () => start,
    });

    expect(await session.signOut()).toBeUndefined();
    expect(session.isSignedIn()).toBe(false);
  });
});
