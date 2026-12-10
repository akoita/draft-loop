import { sensitiveKeyPattern } from "@draft-loop/storage/audit-trail";
import { StorageSecurityError, StorageValidationError } from "@draft-loop/storage/errors";
import { requireNonEmpty } from "@draft-loop/storage/history-records";
import type { SqlSession } from "./sql-client.js";

/** Values at least this long are kept in memory, so a reread costs one tiny query. */
export const cachedRunStateMinimumLength = 256 * 1024;
const cachedRunStateEntries = 2;
/** Only run snapshots are reread within one request; execution records are read once. */
const cachedKeyPrefix = "draft-loop:orchestration:run:";

/**
 * Large values the process read last, by key. A hit is checked against the row's version, its
 * `xmin` and `ctid`, which change on every write; the version query runs under the caller's
 * tenant, so another tenant's row never matches and a changed row is read again.
 */
const largeValues = new Map<string, { readonly version: string; readonly value: string }>();

function remember(key: string, version: string, value: string): void {
  largeValues.delete(key);
  if (!cacheEnabled || !key.startsWith(cachedKeyPrefix)) return;
  if (value.length < cachedRunStateMinimumLength) return;
  largeValues.set(key, { version, value });
  while (largeValues.size > cachedRunStateEntries) {
    const oldest = largeValues.keys().next().value;
    if (oldest === undefined) break;
    largeValues.delete(oldest);
  }
}

let cacheEnabled = false;

/**
 * Turns the large-value cache on for this process. Only the API calls it: one review read asks
 * for the same run several times. The worker leaves it off, since it already holds its run and
 * the embedding model in a tight memory limit.
 */
export function enableRunStateCache(enabled = true): void {
  cacheEnabled = enabled;
  if (!enabled) largeValues.clear();
}

/** Forgets every remembered value; tests use it to start clean. */
export function forgetCachedRunState(): void {
  largeValues.clear();
}

const versionColumn = "xmin::text || ':' || ctid::text AS version";

/**
 * The key-value port the orchestrator keeps run state in, as rows of one tenant. It refuses the
 * same credential-like keys as the local store, and a write is one upsert. A run's snapshot can
 * hold megabytes, and one review read asks for it several times, so a large value is fetched
 * again only when its row changed.
 */
export function createRunState(client: SqlSession) {
  return {
    get: async (key: string): Promise<string | undefined> => {
      requireNonEmpty(key, "key");
      const cached = largeValues.get(key);
      if (cached !== undefined) {
        const [current] = await client.query(
          `SELECT ${versionColumn} FROM run_state_entries WHERE key = $1`,
          [key],
        );
        if (current !== undefined && String(current.version) === cached.version) {
          // Most recently used last, so the oldest entry leaves first.
          largeValues.delete(key);
          largeValues.set(key, cached);
          return cached.value;
        }
      }
      const [row] = await client.query(
        `SELECT value, ${versionColumn} FROM run_state_entries WHERE key = $1`,
        [key],
      );
      if (row === undefined) {
        largeValues.delete(key);
        return undefined;
      }
      const value = String(row.value);
      remember(key, String(row.version), value);
      return value;
    },
    set: async (key: string, value: string): Promise<void> => {
      requireNonEmpty(key, "key");
      if (sensitiveKeyPattern.test(key)) {
        throw new StorageSecurityError(
          "Sensitive provider or credential values are not persisted.",
        );
      }
      // Postgres text cannot hold NUL; refuse it rather than store something else.
      if (value.includes("\0")) {
        throw new StorageValidationError("Run state values must not contain NUL");
      }
      largeValues.delete(key);
      await client.query(
        `INSERT INTO run_state_entries (key, value) VALUES ($1, $2)
         ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [key, value],
      );
    },
  };
}
