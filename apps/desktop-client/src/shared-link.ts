import { parseServerAddress } from "./server-address.js";

/**
 * The link to a review someone shared (`https://server/#shared=TOKEN`), read from what the
 * person copied. The app opens it only on a server the person already uses, so a link cannot
 * bring the app to an address its sender chose.
 */
export type SharedLink =
  | { readonly kind: "open"; readonly origin: string; readonly fragment: string }
  | { readonly kind: "unknown-server"; readonly origin: string }
  | { readonly kind: "not-a-link" };

export function readSharedLink(copied: string, knownOrigins: readonly string[]): SharedLink {
  let url: URL;
  try {
    url = new URL(copied.trim());
  } catch {
    return { kind: "not-a-link" };
  }
  const token = new URLSearchParams(url.hash.slice(1)).get("shared") ?? "";
  const { hash: fragment } = url;
  url.hash = "";
  const address = parseServerAddress(url.href);
  // The same token shape the server's own screen accepts (`apps/web/src/shared-review-link.ts`).
  if (!address.ok || fragment !== `#shared=${token}` || !/^[A-Za-z0-9_-]{43}$/u.test(token))
    return { kind: "not-a-link" };
  return knownOrigins.includes(address.origin)
    ? { kind: "open", origin: address.origin, fragment }
    : { kind: "unknown-server", origin: address.origin };
}
