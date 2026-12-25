import type { KeyValueStorage } from "@draft-loop/client-core/token-store";

/**
 * The desktop app's sign-in through the system browser, where the person's saved passwords and
 * passkeys are. The app opens the provider's page there, receives the answer on a loopback address
 * and keeps the session in the system keychain. Absent in a browser and in older desktop apps.
 */
export interface DesktopBrowserSignIn {
  /** The loopback address the provider returns to. */
  readonly redirectUri: string;
  /** Opens the provider's page and resolves with the query it answered. */
  signIn(url: string): Promise<string>;
  /** The tab's storage, with the entry `sessionKey` also kept between launches. */
  storage(tab: () => KeyValueStorage | undefined, sessionKey: string): KeyValueStorage;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** The hook, when the page runs in a desktop app that signs in through the browser. */
export function desktopBrowserSignIn(
  scope: unknown = globalThis,
): DesktopBrowserSignIn | undefined {
  if (!isRecord(scope)) return undefined;
  const host = scope.draftLoopDesktop;
  if (!isRecord(host) || host.host !== "desktop" || !isRecord(host.browserSignIn)) return undefined;
  const { redirectUri, savedSession, signIn, save, clear } = host.browserSignIn;
  if (
    typeof redirectUri !== "string" ||
    typeof signIn !== "function" ||
    typeof save !== "function" ||
    typeof clear !== "function"
  )
    return undefined;
  let saved = typeof savedSession === "string" ? savedSession : null;
  return {
    redirectUri,
    async signIn(url) {
      const search: unknown = await signIn(url);
      if (typeof search !== "string") throw new Error("The desktop app gave no answer.");
      return search;
    },
    storage: (tab, sessionKey) => ({
      getItem: (key) => tab()?.getItem(key) ?? (key === sessionKey ? saved : null),
      setItem(key, value) {
        if (key === sessionKey) {
          saved = value;
          save(value);
        }
        tab()?.setItem(key, value);
      },
      removeItem(key) {
        if (key === sessionKey) {
          saved = null;
          clear();
        }
        tab()?.removeItem(key);
      },
    }),
  };
}
