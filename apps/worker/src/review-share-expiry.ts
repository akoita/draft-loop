/**
 * Shared reviews' expiry: a link opens nothing from its date on, and the copy behind it is
 * deleted the next time the worker starts. It logs only the count.
 */

import { createPostgresTenantDirectory } from "@draft-loop/storage-postgres";

import { errorFields, logLine } from "./logging.js";

/** Opens a one-connection directory, sweeps and closes; a failure is logged, never thrown. */
export async function runReviewShareExpiry(wiring: {
  readonly databaseUrl: string;
  readonly databaseSchema: string;
}): Promise<number | undefined> {
  let directory: Awaited<ReturnType<typeof createPostgresTenantDirectory>> | undefined;
  try {
    directory = await createPostgresTenantDirectory({
      connectionString: wiring.databaseUrl,
      schema: wiring.databaseSchema,
      maxConnections: 1,
    });
    const deleted = await directory.deleteExpiredReviewShares();
    if (deleted > 0) console.info(logLine("INFO", "expired review shares deleted", { deleted }));
    return deleted;
  } catch (error) {
    console.error(logLine("ERROR", "review share expiry failed", { err: errorFields(error) }));
    return undefined;
  } finally {
    await directory?.close();
  }
}
