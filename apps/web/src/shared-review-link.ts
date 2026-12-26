/**
 * The link to a review someone shared (`/#shared=TOKEN`). The secret sits after `#`, so the
 * browser never sends it with a page request; the screen tidies the address as soon as it is read.
 */
import { createReviewLinkMemory } from "./review-link.js";

/** The token an address's fragment names, or undefined. */
export function sharedReviewFromHash(hash: string): string | undefined {
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const token = params.get("shared") ?? "";
  return /^[A-Za-z0-9_-]{43}$/u.test(token) ? token : undefined;
}

/** The address a person sends to their readers. */
export function sharedReviewLink(origin: string, token: string): string {
  return `${origin}/#shared=${token}`;
}

/** The link this tab opened, kept through the sign-in round trip and a reload until it is closed. */
export const sharedReviewMemory = createReviewLinkMemory(
  () => globalThis.sessionStorage,
  "draft-loop.shared-review",
);
