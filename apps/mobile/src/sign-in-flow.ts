import type { OidcSession } from "@draft-loop/client-core/oidc-session";
import { SignInEndedError, signInNotices } from "@draft-loop/client-core/oidc-session";
import { t } from "@lingui/core/macro";

/**
 * The phone app's sign-in states (#3359). `unavailable` recovers: the person tries again once the
 * server answers. `unsupported` does not: this server offers no sign-in the app can use.
 */
export type SignInState =
  | { readonly kind: "checking" }
  | { readonly kind: "unavailable"; readonly notice: string }
  | { readonly kind: "unsupported"; readonly notice: string }
  | { readonly kind: "signedOut"; readonly notice?: string }
  | { readonly kind: "signingIn" }
  | { readonly kind: "signedIn" };

/** What the system browser's sign-in page answered: the app's address, or the person left. */
export type AuthSessionResult =
  | { readonly type: "success"; readonly url: string }
  | { readonly type: "cancel" | "dismiss" | "locked" | "opened" };

export interface SignInFlowOptions {
  readonly session: Pick<OidcSession, "isSignedIn" | "prepare" | "begin" | "complete" | "signOut">;
  /** Opens the provider's page in the system browser and waits for it to return to the app. */
  readonly openAuthSession: (url: string, redirectUri: string) => Promise<AuthSessionResult>;
  readonly redirectUri: string;
}

export const phoneNotices = () =>
  ({
    unavailable: t`Redakloop cannot be reached. Check your connection, then try again.`,
    unsupported: t`This Redakloop server does not offer sign-in from the phone app. Use the web app instead.`,
  }) as const;

/** The query part of the address the provider returned to, as the session reads it. */
function searchOf(url: string): string {
  const start = url.indexOf("?");
  if (start === -1) return "";
  const end = url.indexOf("#", start);
  return end === -1 ? url.slice(start) : url.slice(start, end);
}

/**
 * Sign-in through the provider's page in the system browser (RFC 8252), never a web view inside
 * the app. Each step returns the next state; none of them logs a token or an address.
 */
export function createSignInFlow(options: SignInFlowOptions) {
  const { session } = options;
  return {
    /** The state when the app opens: signed in when the phone holds tokens from last time. */
    opened(): SignInState {
      if (session.isSignedIn()) return { kind: "signedIn" };
      session.prepare();
      return { kind: "signedOut" };
    },

    async signIn(): Promise<SignInState> {
      try {
        const url = await session.begin();
        const result = await options.openAuthSession(url, options.redirectUri);
        // Closing the browser is a choice, not a failure: the sign-in screen stays as it was.
        if (result.type !== "success") return { kind: "signedOut" };
        const done = await session.complete(searchOf(result.url));
        return done ? { kind: "signedIn" } : { kind: "signedOut", notice: signInNotices().failed };
      } catch (error) {
        return {
          kind: "signedOut",
          notice: error instanceof SignInEndedError ? error.notice : signInNotices().failed,
        };
      }
    },

    /** Forgets the tokens and revokes the refresh token at the provider. */
    async signOut(): Promise<SignInState> {
      try {
        await session.signOut();
      } catch {
        // The tokens are gone from the phone either way.
      }
      return { kind: "signedOut" };
    },

    /** The session ended during a call, for example an expired sign-in. */
    ended(notice: string): SignInState {
      return { kind: "signedOut", notice };
    },
  };
}

export type SignInFlow = ReturnType<typeof createSignInFlow>;
