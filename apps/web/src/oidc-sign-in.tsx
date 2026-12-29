import type { ApiClient } from "@draft-loop/client-core/api-client";
import { readAuthorizationResponse } from "@draft-loop/client-core/oidc-model";
import {
  type OidcSession,
  SignInEndedError,
  signedInClient,
  signInNotices,
} from "@draft-loop/client-core/oidc-session";
import { t } from "@lingui/core/macro";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccountScreenLanguage } from "./account-screen-language.js";
import { Shell } from "./app.js";
import { BetaSignUp } from "./beta-sign-up.js";
import { forgetDrafts } from "./certification-drafts.js";
import { EntryCard } from "./entry-page.js";
import { Landing } from "./landing.js";
import { forgetMember, isReturningMember, rememberMember } from "./returning-member.js";

export interface OidcSignInProps {
  /** Why the last session ended or the last attempt failed. */
  readonly notice?: string;
  /** Set while the screen goes to the provider or finishes a sign-in. */
  readonly busy?: boolean;
  readonly onSignIn: () => void;
  /** Called when the person points at or focuses the button, to wake the provider early. */
  readonly onPrepare?: () => void;
  /** This browser opened an account before: the text greets a returning member. */
  readonly returning?: boolean;
  /** The desktop app waits for the sign-in in the system browser; the button opens it again. */
  readonly inBrowser?: boolean;
}

/** How long Signing in shows before the screen says the provider may be waking up. */
export const slowSignInMs = 4000;

/** Whether `busy` has lasted longer than {@link slowSignInMs}. */
function useSlow(busy: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), slowSignInMs);
    return () => clearTimeout(timer);
  }, [busy]);
  return slow;
}

/** The sign-in text, the last notice and the button, without the page around them. */
function SignInBlock({
  notice,
  busy = false,
  onSignIn,
  onPrepare,
  returning = false,
  inBrowser = false,
}: OidcSignInProps) {
  const slow = useSlow(busy);
  if (inBrowser)
    return (
      <>
        <p role="status">{t`Finish signing in in your browser. This window then opens by itself.`}</p>
        <button type="button" onClick={onSignIn}>
          {t`Open the browser again`}
        </button>
      </>
    );
  return (
    <>
      <p>
        {returning
          ? t`Sign in to pick up where you left off.`
          : t`Sign in with the email address your invitation was sent to.`}
      </p>
      {notice === undefined ? null : (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={onSignIn}
        onPointerEnter={onPrepare}
        onFocus={onPrepare}
      >
        {busy ? t`Signing in` : t`Sign in`}
      </button>
      {slow ? (
        <p className="notice" role="status">
          {t`The sign-in service is waking up. After a quiet spell this can take up to a minute.`}
        </p>
      ) : null}
    </>
  );
}

/** Sends the person to the identity provider to sign in. */
export function OidcSignIn(
  props: OidcSignInProps & {
    readonly waitlist?: boolean;
    /** The token of a waitlist confirmation link the visitor opened. */
    readonly waitlistConfirmToken?: string;
  },
) {
  const { waitlist = false, waitlistConfirmToken, ...signIn } = props;
  // While the beta is open, a visitor who is not signed in sees the landing page (#2567).
  if (waitlist && signIn.busy !== true && signIn.inBrowser !== true)
    return (
      <Landing
        signIn={<SignInBlock {...signIn} />}
        returning={signIn.returning === true}
        {...(waitlistConfirmToken === undefined ? {} : { confirmToken: waitlistConfirmToken })}
      />
    );
  return (
    <EntryCard title={signIn.returning === true ? t`Welcome back` : t`Sign in`}>
      <SignInBlock {...signIn} />
    </EntryCard>
  );
}

/** Where the screen is, and how it leaves for the provider and tidies its address on return. */
export interface ScreenNavigation {
  readonly search: string;
  assign(url: string): void;
  /** Drops the provider's answer from the address, so a reload does not replay it. */
  clearQuery(): void;
}

export interface OidcAppProps {
  readonly session: OidcSession;
  readonly createClient: (token: string) => ApiClient;
  readonly navigation: ScreenNavigation;
  /** The provider's page where a person sets up a passkey or an authenticator app. */
  readonly signInSecurity?: string;
  /** The public beta is open: a signed-out visitor sees the landing page and waitlist. */
  readonly waitlist?: boolean;
  /** The code an invite email's link carried: sign-in comes first and sign-up fills it in. */
  readonly inviteCode?: string;
  /**
   * The person just chose their password from the invite email (`#welcome`): the screen goes
   * straight on to the provider's sign-in, without the landing page or a Sign in press.
   */
  readonly welcome?: boolean;
  /** Called once the invite's account exists, so the kept code is forgotten. */
  readonly onInviteUsed?: () => void;
  /** The token of a waitlist confirmation link the visitor opened. */
  readonly waitlistConfirmToken?: string;
  /**
   * The desktop app: opens the provider's page in the system browser and resolves with its answer,
   * instead of leaving the screen for it.
   */
  readonly signInInBrowser?: (url: string) => Promise<string>;
}

/** `resuming`: a new tab asks the provider, without its page, whether the person is still signed in. */
type Phase = "resuming" | "completing" | "signed-out" | "signed-in";

/** The web screen when the API signs people in through the identity provider (ADR 0011, D6). */
export function OidcApp({
  session,
  createClient,
  navigation,
  signInSecurity,
  waitlist = false,
  welcome = false,
  inviteCode,
  onInviteUsed,
  waitlistConfirmToken,
  signInInBrowser,
}: OidcAppProps) {
  const [phase, setPhase] = useState<Phase>(() =>
    readAuthorizationResponse(navigation.search) !== undefined
      ? "completing"
      : session.isSignedIn()
        ? "signed-in"
        : session.canResume()
          ? "resuming"
          : "signed-out",
  );
  const [notice, setNotice] = useState<string | undefined>(
    () =>
      session.takeNotice() ??
      (inviteCode === undefined
        ? undefined
        : t`Your invite is ready. Sign in with the email address the invite was sent to; the code is filled in for you.`),
  );
  const [leaving, setLeaving] = useState(false);
  const [inBrowser, setInBrowser] = useState(false);
  const attempt = useRef(0);
  // The system browser may still be signed in after a sign-out here: ask for the sign-in again, so
  // the person can choose another account.
  const signedOutHere = useRef(false);
  // A verified sign-in with no account sees beta sign-up; a new account remounts the app.
  const [needsAccount, setNeedsAccount] = useState(false);
  const [accountVersion, setAccountVersion] = useState(0);

  const signIn = useCallback(async () => {
    attempt.current += 1;
    const current = attempt.current;
    setLeaving(true);
    try {
      const url = await session.begin(signedOutHere.current ? { again: true } : {});
      if (signInInBrowser === undefined) {
        navigation.assign(url);
        return;
      }
      if (attempt.current !== current) return;
      setNotice(undefined);
      setInBrowser(true);
      const search = await signInInBrowser(url);
      const signedIn = await session.complete(search);
      if (attempt.current !== current) return;
      signedOutHere.current = false;
      setPhase(signedIn ? "signed-in" : "signed-out");
    } catch (error) {
      // A newer attempt replaced this one and owns the screen.
      if (attempt.current !== current) return;
      const notices = signInNotices();
      const fallback = signInInBrowser === undefined ? notices.unreachable : notices.failed;
      setNotice(error instanceof SignInEndedError ? error.notice : fallback);
    }
    setInBrowser(false);
    setLeaving(false);
  }, [session, navigation, signInInBrowser]);

  // The provider may sleep when idle: start waking it as soon as the sign-in screen shows. The
  // public landing page waits for the person to point at Sign in, so visitors do not wake it.
  useEffect(() => {
    if (phase === "signed-out" && !waitlist) session.prepare();
  }, [phase, waitlist, session]);

  // Back from choosing a password: go on to sign-in once, without a press. A failure leaves the
  // ordinary screen and its notice.
  const [welcoming, setWelcoming] = useState(welcome);
  useEffect(() => {
    if (!welcoming || phase !== "signed-out") return;
    setWelcoming(false);
    void signIn();
  }, [welcoming, phase, signIn]);

  // Someone already signed in at the provider opens the app in a new tab without the landing page
  // or a second press of Sign in; with no session there, the provider sends them straight back.
  useEffect(() => {
    if (phase !== "resuming") return;
    let current = true;
    session.begin({ silent: true }).then(
      (url) => {
        if (current) navigation.assign(url);
      },
      () => {
        if (current) setPhase("signed-out");
      },
    );
    return () => {
      current = false;
    };
  }, [phase, session, navigation]);

  useEffect(() => {
    if (phase !== "completing") return;
    let current = true;
    session.complete(navigation.search).then(
      (signedIn) => {
        navigation.clearQuery();
        if (current) setPhase(signedIn ? "signed-in" : "signed-out");
      },
      (error: unknown) => {
        navigation.clearQuery();
        if (!current) return;
        setNotice(error instanceof SignInEndedError ? error.notice : signInNotices().failed);
        setPhase("signed-out");
      },
    );
    return () => {
      current = false;
    };
  }, [phase, session, navigation]);

  // The sign-up screen reads the signed-in address from it to offer the waitlist.
  const signedInToken = useCallback(() => session.accessToken(), [session]);

  const client = useMemo(() => {
    if (phase !== "signed-in") return undefined;
    function end(message: string | undefined, atProvider: boolean) {
      if (!atProvider) {
        session.clear();
        setNotice(message);
        setPhase("signed-out");
        return;
      }
      setLeaving(true);
      void session.signOut(message).then((url) => {
        signedOutHere.current = signInInBrowser !== undefined;
        if (url !== undefined && signInInBrowser === undefined) {
          navigation.assign(url);
          return;
        }
        setLeaving(false);
        setNotice(message);
        setPhase("signed-out");
      });
    }
    return {
      end,
      api: signedInClient(
        session,
        createClient,
        end,
        () => setNeedsAccount(true),
        () => rememberMember(),
      ),
    };
  }, [phase, session, createClient, navigation, signInInBrowser]);

  if (client === undefined || leaving)
    return (
      <OidcSignIn
        // An invited visitor and the desktop app skip the landing page and go straight to sign-in.
        waitlist={waitlist && inviteCode === undefined && !welcome && signInInBrowser === undefined}
        inBrowser={inBrowser}
        {...(waitlistConfirmToken === undefined ? {} : { waitlistConfirmToken })}
        {...(notice === undefined ? {} : { notice })}
        busy={phase === "completing" || phase === "resuming" || leaving}
        returning={isReturningMember()}
        onPrepare={() => session.prepare()}
        onSignIn={() => void signIn()}
      />
    );

  if (needsAccount)
    return (
      <BetaSignUp
        client={client.api}
        {...(inviteCode === undefined ? {} : { initialCode: inviteCode })}
        onSignedUp={() => {
          onInviteUsed?.();
          setNeedsAccount(false);
          setAccountVersion((version) => version + 1);
        }}
        onSignOut={() => client.end(undefined, true)}
        accessToken={signedInToken}
      />
    );

  return (
    <AccountScreenLanguage key={accountVersion} client={client.api}>
      <Shell
        mode="sign-in"
        client={client.api}
        onSignOut={() => {
          forgetDrafts();
          client.end(undefined, true);
        }}
        {...(signInSecurity === undefined ? {} : { signInSecurity })}
        // An operator's second step counts for a limited time; this asks for it again. The API
        // takes no operator call from the desktop app, which offers none.
        {...(signInInBrowser === undefined
          ? {
              onConfirmOperator: () =>
                session.begin({ again: true }).then((url) => navigation.assign(url)),
            }
          : {})}
        // The provider deleted the account and its sessions: leave without its sign-out page.
        onAccountDeleted={(notice) => {
          forgetMember();
          forgetDrafts();
          client.end(notice, false);
        }}
      />
    </AccountScreenLanguage>
  );
}
