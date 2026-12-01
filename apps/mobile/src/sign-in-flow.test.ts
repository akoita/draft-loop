import { SignInEndedError, signInNotices } from "@draft-loop/client-core/oidc-session";
import { phoneRedirectUri, serverAddress } from "./phone-config";
import { type AuthSessionResult, createSignInFlow } from "./sign-in-flow";

function fakeSession(signedIn = false) {
  const calls: string[] = [];
  return {
    calls,
    isSignedIn: () => signedIn,
    prepare: () => void calls.push("prepare"),
    begin: async () => {
      calls.push("begin");
      return "https://id.example/auth?state=s";
    },
    complete: async (search: string) => {
      calls.push(`complete ${search}`);
      if (search.includes("error")) throw new SignInEndedError(signInNotices().refused);
      return search.includes("code=");
    },
    signOut: async () => {
      calls.push("signOut");
      return undefined;
    },
  };
}

function flowWith(session: ReturnType<typeof fakeSession>, result: AuthSessionResult) {
  const opened: string[] = [];
  const flow = createSignInFlow({
    session,
    redirectUri: phoneRedirectUri,
    openAuthSession: async (url, redirectUri) => {
      opened.push(`${url} -> ${redirectUri}`);
      return result;
    },
  });
  return { flow, opened };
}

describe("the phone's sign-in states (#3359)", () => {
  it("opens signed in when the phone holds tokens from last time", () => {
    const { flow } = flowWith(fakeSession(true), { type: "cancel" });
    expect(flow.opened()).toEqual({ kind: "signedIn" });
  });

  it("opens signed out and wakes the provider when it holds none", () => {
    const session = fakeSession();
    expect(flowWith(session, { type: "cancel" }).flow.opened()).toEqual({ kind: "signedOut" });
    expect(session.calls).toEqual(["prepare"]);
  });

  it("signs in through the system browser and the app's own address", async () => {
    const session = fakeSession();
    const { flow, opened } = flowWith(session, {
      type: "success",
      url: `${phoneRedirectUri}?code=c1&state=s#ignored`,
    });

    expect(await flow.signIn()).toEqual({ kind: "signedIn" });
    expect(opened).toEqual([`https://id.example/auth?state=s -> ${phoneRedirectUri}`]);
    expect(session.calls).toContain("complete ?code=c1&state=s");
  });

  it("stays signed out without a notice when the person closes the browser", async () => {
    const { flow } = flowWith(fakeSession(), { type: "cancel" });
    expect(await flow.signIn()).toEqual({ kind: "signedOut" });
  });

  it("says why when the provider refuses the sign-in", async () => {
    const { flow } = flowWith(fakeSession(), {
      type: "success",
      url: `${phoneRedirectUri}?error=access_denied&state=s`,
    });
    expect(await flow.signIn()).toEqual({
      kind: "signedOut",
      notice: signInNotices().refused,
    });
  });

  it("says the sign-in failed when the answer cannot be read", async () => {
    const { flow } = flowWith(fakeSession(), { type: "success", url: phoneRedirectUri });
    expect(await flow.signIn()).toEqual({ kind: "signedOut", notice: signInNotices().failed });
  });

  it("signs out through the session, which revokes at the provider", async () => {
    const session = fakeSession(true);
    const { flow } = flowWith(session, { type: "cancel" });
    expect(await flow.signOut()).toEqual({ kind: "signedOut" });
    expect(session.calls).toEqual(["signOut"]);
  });

  it("returns to sign-in with the session's notice when it expires", () => {
    const { flow } = flowWith(fakeSession(true), { type: "cancel" });
    expect(flow.ended(signInNotices().expired)).toEqual({
      kind: "signedOut",
      notice: signInNotices().expired,
    });
  });
});

describe("the build's server address", () => {
  it("reads it without a trailing slash, and nothing when the build names none", () => {
    expect(serverAddress("https://api.example/ ")).toBe("https://api.example");
    expect(serverAddress(undefined)).toBeUndefined();
    expect(serverAddress("")).toBeUndefined();
  });
});
