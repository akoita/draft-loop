import {
  createTokenStore as createKeyedTokenStore,
  type TokenStore,
} from "@draft-loop/client-core/token-store";
import { t } from "@lingui/core/macro";
/** The API's rule for the owner token (ADR 0011, phase 1): long, with no whitespace. */
export const ownerTokenMinimumLength = 32;

const storageKey = "draft-loop.owner-token";

export type { TokenStore };

/** Keeps the token in the tab's session storage; `key` names the entry, the owner token's by default. */
export function createTokenStore(
  storage: () => Storage | undefined,
  key: string = storageKey,
): TokenStore {
  return createKeyedTokenStore(storage, key);
}

/** Why a pasted token cannot be the owner token, or `undefined` when it can. */
export function ownerTokenProblem(token: string): string | undefined {
  if (token.length === 0) return t`Paste the owner token.`;
  if (/\s/u.test(token)) return t`The owner token has no spaces or line breaks.`;
  if (token.length < ownerTokenMinimumLength)
    return t`The owner token is at least ${ownerTokenMinimumLength} characters long.`;
  return undefined;
}
