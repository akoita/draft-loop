import { ArtifactHistoryError } from "./local-artifact-history.js";
import { retryTransient, type TransientRetryOptions } from "./run-cv-selection-retry.js";

/** What the line names when a run's history could not be saved: never the run's content. */
export function historySaveFailure(error: unknown): string {
  if (error instanceof ArtifactHistoryError) return `inconsistent history (${error.check})`;
  return error instanceof Error && /^[A-Za-z]{1,40}$/u.test(error.name) ? error.name : "unknown";
}

/**
 * Save a run's rounds, findings and versions after the engine advanced it (#3953).
 *
 * The run's own state is already saved by then, so a failed save left a finished run whose
 * record and findings report stayed at an earlier round, with nothing in the logs. A refused
 * database call is tried again; an inconsistent history is not, since it fails the same way.
 * A failure that remains writes one content-free line naming its cause, then is rethrown.
 */
export async function saveRunHistory(
  save: () => Promise<void>,
  io: { readonly write: (line: string) => void },
  options: TransientRetryOptions = {},
): Promise<void> {
  try {
    await retryTransient(async () => {
      try {
        await save();
      } catch (error) {
        if (error instanceof ArtifactHistoryError) throw new Permanent(error);
        throw error;
      }
    }, options);
  } catch (caught) {
    const error = caught instanceof Permanent ? caught.cause : caught;
    io.write(`Run history not saved: ${historySaveFailure(error)}.`);
    throw error;
  }
}

/** Ends the retries at once: `retryTransient` stops on an AbortError. */
class Permanent extends Error {
  constructor(override readonly cause: unknown) {
    super("permanent");
    this.name = "AbortError";
  }
}
