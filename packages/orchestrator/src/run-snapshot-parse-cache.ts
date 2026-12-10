import type { RunSnapshot } from "./index.js";

/** Snapshot text at least this long keeps its parsed form, so rereading it costs no parse. */
const parsedSnapshotMinimumLength = 256 * 1024;
const parsedSnapshotEntries = 2;
let cacheEnabled = false;

/** Turns parsed-snapshot reuse on for this process; only the API does, see `enableRunStateCache`. */
export function enableParsedRunSnapshotCache(enabled = true): void {
  cacheEnabled = enabled;
  if (!enabled) parsedSnapshots.clear();
}

const parsedSnapshots = new Map<string, { readonly text: string; readonly run: RunSnapshot }>();

/**
 * One review read loads the same run several times, and a finished run's snapshot can hold
 * megabytes. The parsed snapshot is deeply frozen, so callers may share it; it is reused only
 * for the very same text, which storage reads again whenever the run changes.
 */
export function parsedRunSnapshot(
  runId: string,
  text: string,
  freeze: (run: RunSnapshot) => RunSnapshot,
): RunSnapshot {
  const cached = parsedSnapshots.get(runId);
  if (cached !== undefined && cached.text === text) {
    parsedSnapshots.delete(runId);
    parsedSnapshots.set(runId, cached);
    return cached.run;
  }
  const run = freeze(JSON.parse(text) as RunSnapshot);
  parsedSnapshots.delete(runId);
  if (cacheEnabled && text.length >= parsedSnapshotMinimumLength) {
    parsedSnapshots.set(runId, { text, run });
    while (parsedSnapshots.size > parsedSnapshotEntries) {
      const oldest = parsedSnapshots.keys().next().value;
      if (oldest === undefined) break;
      parsedSnapshots.delete(oldest);
    }
  }
  return run;
}

/** Forgets every parsed snapshot; tests use it to start clean. */
export function forgetParsedRunSnapshots(): void {
  parsedSnapshots.clear();
}
