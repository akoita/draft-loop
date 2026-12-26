import { type ApiSchemas, createApiClient } from "@draft-loop/client-core/api-client";
import { signInSecurityUrl } from "@draft-loop/client-core/oidc-model";
import { createOidcSession, tokensKey } from "@draft-loop/client-core/oidc-session";
import { currentScreenLanguage, type ScreenLocale, ScreensI18nProvider } from "@draft-loop/ui/i18n";
import { type ReactNode, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.js";
import { desktopBrowserSignIn } from "./desktop-browser-sign-in.js";
import { desktopSignIn, withDesktopSignIn } from "./desktop-sign-in.js";
import { installErrorReporting, sendErrorReport } from "./error-reporting.js";
import {
  forgetInviteCode,
  inviteCodeFromHash,
  keepInviteCode,
  keptInviteCode,
  waitlistConfirmTokenFromHash,
  welcomeFromHash,
} from "./invite-link.js";
import { NewReleaseWatch } from "./new-release.js";
import { OidcApp, type ScreenNavigation } from "./oidc-sign-in.js";
import { reviewLinkMemory, reviewRunFromHash } from "./review-link.js";
import {
  desktopScreenLanguage,
  initialScreenLocale,
  saveScreenLanguage,
} from "./screen-language-choice.js";
import { ServiceNoticeWatch } from "./service-notice.js";
import { createTokenStore } from "./session.js";
import {
  keepLaterSharedReviews,
  sharedReviewFromHash,
  sharedReviewMemory,
} from "./shared-review-link.js";
import { ServiceUnreachable } from "./sign-in.js";
import "./styles.css";
// After the web's own styles, so the shared screens keep the desktop's look.
import "@draft-loop/ui/styles.css";

// Before anything renders, so a crash at start-up is reported too (#2464).
installErrorReporting({
  target: window,
  send: sendErrorReport(),
  route: () => location.pathname,
  build: document.querySelector('script[type="module"][src]')?.getAttribute("src") ?? "unknown",
});

const element = document.getElementById("root");
if (element === null) throw new Error("The page has no root element.");
const root = createRoot(element);
const createClient = (token: string) => createApiClient({ token });
const localStorage = () => globalThis.localStorage;
// The saved screen language, else the browser's (the desktop client's window passes its own);
// development builds also take `?locale=pseudo` from the address.
const desktopLanguage = desktopScreenLanguage();
const firstScreenLocale = initialScreenLocale({
  storage: localStorage,
  desktop: desktopLanguage,
  languages: navigator.languages,
  search: location.search,
  development: import.meta.env.DEV,
});

/** The screens in the chosen language; Settings changes it and it is saved here. */
function Screens({ children }: { readonly children: ReactNode }) {
  const [locale, setLocale] = useState<ScreenLocale>(firstScreenLocale);
  return (
    <ScreensI18nProvider
      locale={locale}
      onChoose={(language) => {
        saveScreenLanguage(localStorage, language, desktopLanguage);
        setLocale(language);
      }}
    >
      {children}
    </ScreensI18nProvider>
  );
}

// An emailed link carries its secret after `#`: keep an invite's code for this tab, read a
// waitlist confirmation's token once, and tidy the address.
const linkedInvite = inviteCodeFromHash(location.hash);
const waitlistConfirmToken = waitlistConfirmTokenFromHash(location.hash);
const welcome = welcomeFromHash(location.hash);
if (linkedInvite !== undefined) keepInviteCode(globalThis.sessionStorage, linkedInvite);
if (linkedInvite !== undefined || waitlistConfirmToken !== undefined || welcome) {
  history.replaceState(null, "", `${location.pathname}${location.search}`);
}
// The approval email's link names a run; the screens open it once they are there.
const linkedReview = reviewRunFromHash(location.hash);
if (linkedReview !== undefined) {
  reviewLinkMemory.keep(linkedReview);
  history.replaceState(null, "", `${location.pathname}${location.search}`);
}
// A shared review's link holds its secret after `#` too; the screens open it after sign-in.
const linkedShare = sharedReviewFromHash(location.hash);
if (linkedShare !== undefined) {
  sharedReviewMemory.keep(linkedShare);
  history.replaceState(null, "", `${location.pathname}${location.search}`);
}
keepLaterSharedReviews(window);
const inviteCode = keptInviteCode(globalThis.sessionStorage);

/** The screen's own address, where the identity provider returns after signing in and out. */
const screenAddress = `${location.origin}/`;

const navigation: ScreenNavigation = {
  search: location.search,
  assign: (url) => location.assign(url),
  clearQuery: () => history.replaceState(null, "", location.pathname),
};

function screenFor(config: ApiSchemas["AuthConfig"]) {
  if (config.mode === "owner")
    return (
      <App
        tokens={withDesktopSignIn(
          createTokenStore(() => globalThis.sessionStorage),
          desktopSignIn(),
        )}
        createClient={createClient}
      />
    );
  const tabStorage = () => globalThis.sessionStorage;
  // The desktop app signs in through the system browser where the deployment has a client for it.
  const desktop = config.desktopClientId === undefined ? undefined : desktopBrowserSignIn();
  const desktopStorage = desktop?.storage(tabStorage, tokensKey);
  const session = createOidcSession({
    issuer: config.issuer,
    ...(desktop === undefined || config.desktopClientId === undefined
      ? { clientId: config.clientId, redirectUri: screenAddress, lastingStorage: localStorage }
      : {
          clientId: config.desktopClientId,
          redirectUri: desktop.redirectUri,
          revokeOnSignOut: true,
        }),
    fetch: globalThis.fetch.bind(globalThis),
    crypto: globalThis.crypto,
    storage: () => desktopStorage ?? tabStorage(),
    now: () => Date.now(),
    uiLocale: currentScreenLanguage,
  });
  return (
    <OidcApp
      session={session}
      createClient={createClient}
      navigation={navigation}
      signInSecurity={signInSecurityUrl(config.issuer)}
      waitlist={config.waitlist === true}
      welcome={welcome}
      {...(inviteCode === undefined ? {} : { inviteCode })}
      {...(desktop === undefined ? {} : { signInInBrowser: (url: string) => desktop.signIn(url) })}
      onInviteUsed={() => forgetInviteCode(globalThis.sessionStorage)}
      {...(waitlistConfirmToken === undefined ? {} : { waitlistConfirmToken })}
    />
  );
}

// The API says how this deployment signs people in: the owner token, or the identity provider.
createApiClient({})
  .call("GET /v1/auth/config", {})
  .then(screenFor, () => <ServiceUnreachable />)
  .then((screen) =>
    root.render(
      <StrictMode>
        <Screens>
          <ServiceNoticeWatch />
          <NewReleaseWatch />
          {screen}
        </Screens>
      </StrictMode>,
    ),
  );
