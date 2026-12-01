/**
 * Where the phone app finds its Redakloop server and how it signs in there. The server's address
 * comes from the build (`EXPO_PUBLIC_API_URL`); the issuer comes from the server itself.
 */

/** The phone app's public client at the identity provider (infrastructure #181). */
export const phoneClientId = "draft-loop-mobile";

/**
 * Where the provider returns after sign-in: the app's reverse-domain scheme (RFC 8252), which only
 * this app can claim on the phone. The provider accepts no other address for this client.
 */
export const phoneRedirectUri = "com.redakloop.app:/sign-in";

/**
 * The server's address for this build, or `undefined` when the build names none. Expo writes the
 * value into the bundle only where the code names `process.env.EXPO_PUBLIC_API_URL` in full.
 */
export function serverAddress(configured: string | undefined = process.env.EXPO_PUBLIC_API_URL) {
  const value = configured?.trim().replace(/\/+$/u, "");
  return value === undefined || value === "" ? undefined : value;
}
