import type { ApiClient, ApiSchemas } from "@draft-loop/client-core/api-client";
import { createApiClient } from "@draft-loop/client-core/api-client";
import { createOidcSession, signedInClient } from "@draft-loop/client-core/oidc-session";
import { currentScreenLanguage } from "@draft-loop/client-core/screen-locale";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import * as WebBrowser from "expo-web-browser";
import { phoneClientId, phoneRedirectUri } from "./phone-config";
import { secureStorage } from "./secure-storage";
import { createSignInFlow, phoneNotices, type SignInFlow, type SignInState } from "./sign-in-flow";

/** The Web Crypto parts the session needs, from the phone's native crypto. */
const phoneCrypto = {
  getRandomValues: <T extends ArrayBufferView | null>(array: T): T => {
    if (array instanceof Uint8Array) Crypto.getRandomValues(array);
    return array;
  },
  subtle: {
    digest: (_algorithm: AlgorithmIdentifier, data: BufferSource) =>
      Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, data),
  },
} as Pick<Crypto, "getRandomValues" | "subtle">;

/**
 * Asks the server how it signs people in and builds the phone's sign-in on it. Tokens live in
 * secure storage across restarts, and sign-out revokes the refresh token at the provider.
 */
export interface LoadedSignIn {
  readonly flow?: SignInFlow;
  readonly state: SignInState;
  /**
   * The API client for the signed-in member: it refreshes the token and calls `onEnd` with the
   * notice when the sign-in ends, such as an expired one.
   */
  readonly client?: (onEnd: (notice: string) => void) => ApiClient;
}

export async function loadSignIn(apiUrl: string): Promise<LoadedSignIn> {
  let config: ApiSchemas["AuthConfig"];
  try {
    config = await createApiClient({ baseUrl: apiUrl }).call("GET /v1/auth/config", {});
  } catch {
    return { state: { kind: "unavailable", notice: phoneNotices().unavailable } };
  }
  if (config.mode !== "oidc")
    return { state: { kind: "unsupported", notice: phoneNotices().unsupported } };
  const storage = secureStorage(SecureStore);
  const session = createOidcSession({
    issuer: config.issuer,
    clientId: phoneClientId,
    redirectUri: phoneRedirectUri,
    fetch: globalThis.fetch.bind(globalThis),
    crypto: phoneCrypto,
    storage: () => storage,
    lastingStorage: () => storage,
    now: () => Date.now(),
    uiLocale: currentScreenLanguage,
    revokeOnSignOut: true,
  });
  const flow = createSignInFlow({
    session,
    redirectUri: phoneRedirectUri,
    // An ephemeral browser session on iOS keeps no provider cookie after the app signs out.
    openAuthSession: (url, redirectUri) =>
      WebBrowser.openAuthSessionAsync(url, redirectUri, { preferEphemeralSession: true }),
  });
  const client = (onEnd: (notice: string) => void) =>
    signedInClient(
      session,
      (token) => createApiClient({ baseUrl: apiUrl, token }),
      (notice) => onEnd(notice),
    );
  return { flow, state: flow.opened(), client };
}
