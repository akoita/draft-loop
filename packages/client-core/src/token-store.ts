/**
 * The part of a key-value store a token store uses. The browser's session storage fits it, and a
 * phone host can pass its own secure storage.
 */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Where the screen keeps a credential for the tab's lifetime. */
export interface TokenStore {
  read(): string | null;
  write(token: string): void;
  clear(): void;
}

/**
 * Keeps the token in the tab's session storage, so it is gone when the tab closes. Storage can be
 * missing or refuse access in a private window; the screen then keeps the token in memory only.
 * `key` names the entry.
 */
export function createTokenStore(
  storage: () => KeyValueStorage | undefined,
  key: string,
): TokenStore {
  let memory: string | null = null;
  return {
    read() {
      try {
        return storage()?.getItem(key) ?? memory;
      } catch {
        return memory;
      }
    },
    write(token) {
      memory = token;
      try {
        storage()?.setItem(key, token);
      } catch {
        // Memory still holds it.
      }
    },
    clear() {
      memory = null;
      try {
        storage()?.removeItem(key);
      } catch {
        // Nothing stored.
      }
    },
  };
}
