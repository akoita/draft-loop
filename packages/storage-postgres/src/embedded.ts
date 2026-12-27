import { PGlite, type PGliteInterface, type Transaction, types } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

import { migratePostgres } from "./migrations.js";
import { grantStorageAccess, type PostgresTenancy, tenancyOver } from "./postgres-storage.js";
import { poolOver, type SqlClient, type SqlExecutor } from "./sql-client.js";

/**
 * The storage on a Postgres that runs inside this process, for tests and for CV test runs on a
 * person's machine: no server, no Docker, the same migrations, grants and row-level security. It
 * has one connection, so transactions run one at a time and a service never uses it.
 */
const runtimeRole = "draft_loop_app";

/** Column values as the `pg` driver returns them, which is what the storage reads. */
const parsers = { [types.INT8]: (value: string) => value };

export interface EmbeddedPostgresOptions {
  /** The folder that keeps the data between processes; absent keeps it in memory only. */
  readonly dataDir?: string;
}

function executorFor(target: PGliteInterface | Transaction): SqlExecutor {
  return {
    // Like `pg`, a text without parameters may hold several statements.
    query: async (text, parameters = []) => {
      if (parameters.length > 0) {
        return (await target.query<Record<string, unknown>>(text, [...parameters])).rows;
      }
      return ((await target.exec(text)).at(-1)?.rows ?? []) as Record<string, unknown>[];
    },
  };
}

function clientOver(database: PGliteInterface): SqlClient {
  return {
    query: executorFor(database).query,
    transaction: (work, options = {}) =>
      database.transaction(async (transaction) => {
        if (options.readOnlySnapshot === true) {
          await transaction.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
        }
        return work(executorFor(transaction));
      }),
    close: () => database.close(),
  };
}

/** Migrates and grants as the owner; idempotent, so an existing folder opens the same way. */
async function prepare(database: PGliteInterface): Promise<void> {
  const owner = clientOver(database);
  await migratePostgres(owner);
  await owner.query(`DO $$
    BEGIN
      CREATE ROLE ${runtimeRole} NOLOGIN;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$`);
  await grantStorageAccess(owner, "public", runtimeRole);
}

/** The migrated empty database, made once per process and copied for each in-memory store. */
let template: Promise<PGlite> | undefined;

async function openDatabase(dataDir: string | undefined): Promise<PGliteInterface> {
  if (dataDir !== undefined) {
    const database = await PGlite.create({ dataDir, extensions: { vector }, parsers });
    await prepare(database);
    return database;
  }
  template ??= (async () => {
    const database = await PGlite.create({ extensions: { vector }, parsers });
    await prepare(database);
    return database;
  })();
  return (await template).clone();
}

/** Opens the storage in this process, as the runtime role that row-level security binds. */
export async function openEmbeddedTenancy(
  options: EmbeddedPostgresOptions = {},
): Promise<PostgresTenancy> {
  const database = await openDatabase(options.dataDir);
  await database.exec(`SET ROLE ${runtimeRole}`);
  return tenancyOver(poolOver(clientOver(database)));
}
