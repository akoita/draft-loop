import { afterEach, describe, expect, it, vi } from "vitest";

import { type BrowserSignIn, signInState, startBrowserSignIn } from "./browser-sign-in.js";

const issuerOrigin = "https://id.example.test";
let signIn: BrowserSignIn | undefined;

afterEach(() => signIn?.close());

function address(redirectUri: string, changes: Record<string, string> = {}, origin = issuerOrigin) {
  const url = new URL(`${origin}/realms/draft-loop/protocol/openid-connect/auth`);
  const params = {
    response_type: "code",
    code_challenge_method: "S256",
    redirect_uri: redirectUri,
    state: "state-0123456789abcdef",
    ...changes,
  };
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  return url.href;
}

async function start(timeoutMs?: number) {
  const openExternal = vi.fn();
  signIn = await startBrowserSignIn({
    openExternal,
    returnPage: () => "<p>Back to Redakloop</p>",
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });
  return { signIn, openExternal };
}

describe("signInState", () => {
  const redirectUri = "http://127.0.0.1:5000/sign-in";

  it("accepts only a PKCE sign-in at the window's provider that returns to this client", () => {
    expect(signInState(address(redirectUri), issuerOrigin, redirectUri)).toBe(
      "state-0123456789abcdef",
    );
    for (const url of [
      address(redirectUri, {}, "https://evil.example"),
      address(redirectUri, { response_type: "token" }),
      address(redirectUri, { code_challenge_method: "plain" }),
      address(redirectUri, { redirect_uri: "https://evil.example/" }),
      address(redirectUri, { state: "short" }),
      "not a url",
    ])
      expect(() => signInState(url, issuerOrigin, redirectUri)).toThrow();
  });
});

describe("browser sign-in", () => {
  it("opens the browser and hands back the provider's answer once", async () => {
    const { signIn, openExternal } = await start();
    const url = address(signIn.redirectUri);
    const answered = signIn.signIn(url, issuerOrigin);
    expect(openExternal).toHaveBeenCalledWith(url);

    const back = `${signIn.redirectUri}?state=state-0123456789abcdef&code=abc`;
    const page = await fetch(back);

    expect(await page.text()).toContain("Back to Redakloop");
    expect(page.headers.get("cache-control")).toBe("no-store");
    expect(await answered).toBe("?state=state-0123456789abcdef&code=abc");
    expect((await fetch(back)).status).toBe(404);
  });

  it("ignores another state, path or method, and anything before an attempt", async () => {
    const { signIn } = await start();
    const right = `${signIn.redirectUri}?state=state-0123456789abcdef&code=abc`;
    expect((await fetch(right)).status).toBe(404);
    const answered = signIn.signIn(address(signIn.redirectUri), issuerOrigin);

    expect((await fetch(`${signIn.redirectUri}?state=forged&code=x`)).status).toBe(404);
    expect((await fetch(right.replace("/sign-in", "/other"))).status).toBe(404);
    expect((await fetch(right, { method: "POST" })).status).toBe(404);

    await fetch(right);
    expect(await answered).toContain("code=abc");
  });

  it("gives up on an attempt a newer one replaces, and after the timeout", async () => {
    const { signIn } = await start(50);
    const first = signIn.signIn(address(signIn.redirectUri), issuerOrigin);
    const second = signIn.signIn(address(signIn.redirectUri), issuerOrigin);

    await expect(first).rejects.toThrow("newer");
    await expect(second).rejects.toThrow("in time");
  });

  it("opens nothing for an address it refuses", async () => {
    const { signIn, openExternal } = await start();

    await expect(signIn.signIn("https://evil.example/", issuerOrigin)).rejects.toThrow("Refused");
    expect(openExternal).not.toHaveBeenCalled();
  });
});
