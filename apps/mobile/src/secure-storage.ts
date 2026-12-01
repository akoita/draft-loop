import type { KeyValueStorage } from "@draft-loop/client-core/token-store";

/** The synchronous part of the platform's secure storage that the session uses. */
export interface SecureStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  deleteItemAsync(key: string): Promise<void>;
}

/**
 * The session's storage on the phone: the Android Keystore or the iOS Keychain through Expo's
 * secure store. Removal is asynchronous there, so a removed key reads as absent at once.
 */
export function secureStorage(store: SecureStore): KeyValueStorage {
  const removed = new Set<string>();
  return {
    getItem: (key) => (removed.has(key) ? null : store.getItem(key)),
    setItem(key, value) {
      removed.delete(key);
      store.setItem(key, value);
    },
    removeItem(key) {
      removed.add(key);
      store.deleteItemAsync(key).catch(() => {
        // The key stays hidden in memory; the next write replaces it.
      });
    },
  };
}
