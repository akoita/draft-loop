import type { AuditEvent, AuditEventInput } from "@draft-loop/storage";
import { createAccomplishmentLedgerStore } from "./accomplishment-ledgers.js";
import { createAgentConnectionCapStore } from "./agent-connection-caps.js";
import { createAgentTokenStore } from "./agent-tokens.js";
import { createApplications } from "./applications.js";
import { appendAuditEventRow, createAuditEventReads, listAuditEventRows } from "./audit-trail.js";
import { createCandidateRecordAccess } from "./candidate-records.js";
import { createCareerInterviewSessionStore } from "./career-interview-sessions.js";
import { createConsentLedger } from "./consent-ledger.js";
import { consentLedgerGrant } from "./consent-ledger-migration.js";
import { createContentScreening } from "./content-screening.js";
import { contentScreeningGrants } from "./content-screening-migration.js";
import { createCreditLedger } from "./credit-ledger.js";
import { creditLedgerGrants } from "./credit-ledger-migration.js";
import { createCreditPurchases } from "./credit-purchases.js";
import { createFactSuggestionStore } from "./fact-suggestions.js";
import { createIdempotencyKeys } from "./idempotency-keys.js";
import { createKnowledgeBaseOwners } from "./knowledge-base-owners.js";
import { createKnowledgeBaseRecords } from "./knowledge-bases.js";
import { createKnowledgeRunRecords } from "./knowledge-run-records.js";
import { createLexicalIndex } from "./lexical-index.js";
import { migratePostgres, postgresMigrations } from "./migrations.js";
import { createModelCallMeter } from "./model-call-meter.js";
import { createOrganisationErasure } from "./organisation-erasure.js";
import { organisationErasureGrant } from "./organisation-erasure-migration.js";
import { createOrganisationPlans } from "./organisation-plans.js";
import { organisationPlanGrants } from "./organisation-plans-migration.js";
import { createPassageVectorStore } from "./passage-vectors.js";
import { createPrepareCallMeter } from "./prepare-call-meter.js";
import { createRecordArchiveRows } from "./record-archive.js";
import { createCandidateRecordErasure } from "./record-erasure.js";
import { recordErasureGrants } from "./record-erasure-migration.js";
import { createRecordNames } from "./record-names.js";
import { createResearchBriefStore } from "./research-briefs.js";
import { createReviewShareStore } from "./review-shares.js";
import { reviewShareGrants } from "./review-shares-migration.js";
import { createRunHistory } from "./run-history.js";
import { createRunListFields } from "./run-list-fields.js";
import { createRunSpanStore } from "./run-spans.js";
import { createRunState } from "./run-state.js";
import { createSavedApplicationMaterialStore } from "./saved-application-material.js";
import { createSourceEvidenceKindOverrides } from "./source-evidence-kinds.js";
import { createSpendPool } from "./spend-pool.js";
import {
  createSqlClient,
  createSqlPool,
  requireSchemaName,
  requireTenantId,
  type SqlClientOptions,
  type SqlExecutor,
  type SqlPool,
  type SqlSession,
} from "./sql-client.js";
import { tenantDirectoryGrant } from "./tenant-directory-migration.js";
import { createUsageReads } from "./usage.js";
import { createVectorIndex } from "./vector-index.js";
import { createVersionedRecords } from "./versioned-records.js";
import { createWorkJournalNoteStore } from "./work-journal-notes.js";
import { createWorkspaceActivityStore } from "./workspace-activity.js";
import { createWorkspaceRecords } from "./workspace-records.js";
import { createWorkspaceSettings } from "./workspace-settings.js";

/** Where the storage lives, without a tenant: what migrations and grants act on. */
export type PostgresSchemaOptions = Omit<SqlClientOptions, "tenantId">;

/** One tenant's view of the storage. */
export interface PostgresStorageOptions extends PostgresSchemaOptions {
  readonly tenantId: string;
}

/**
 * Applies pending migrations, as a role that owns the schema and may create the `vector`
 * extension. The service runs this before it opens any tenant's store.
 */
export async function migratePostgresStorage(
  options: PostgresSchemaOptions,
): Promise<readonly number[]> {
  const client = createSqlClient(options);
  try {
    return await migratePostgres(client);
  } finally {
    await client.close();
  }
}

const rolePattern = /^[a-z_][a-z0-9_]{0,62}$/u;

/** Lets the service's runtime role read and write the storage tables, and nothing more. */
export async function grantPostgresStorageAccess(
  options: PostgresSchemaOptions,
  role: string,
): Promise<void> {
  const client = createSqlClient(options);
  try {
    await grantStorageAccess(client, options.schema ?? "public", role);
  } finally {
    await client.close();
  }
}

/** The runtime role's grants, over an open client that owns the schema. */
export async function grantStorageAccess(
  client: SqlSession,
  schemaName: string,
  role: string,
): Promise<void> {
  if (!rolePattern.test(role)) throw new Error(`Invalid Postgres role name: ${role}`);
  const schema = requireSchemaName(schemaName);
  await client.transaction(async (executor) => {
    await executor.query(`GRANT USAGE ON SCHEMA ${schema} TO ${role}`);
    await executor.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${schema} TO ${role}`,
    );
    await executor.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${schema} TO ${role}`);
    await executor.query(tenantDirectoryGrant(schema, role));
    await executor.query(consentLedgerGrant(schema, role));
    for (const grant of contentScreeningGrants(schema, role)) await executor.query(grant);
    for (const grant of organisationPlanGrants(schema, role)) await executor.query(grant);
    for (const grant of creditLedgerGrants(schema, role)) await executor.query(grant);
    for (const grant of recordErasureGrants(schema, role)) await executor.query(grant);
    await executor.query(organisationErasureGrant(schema, role));
    for (const grant of reviewShareGrants(schema, role)) await executor.query(grant);
  });
}

/**
 * Fails closed unless row-level security binds this connection and the schema is at least this
 * release's version. A newer schema is accepted: migrations stay readable by the previous release
 * (#2831), so a rollback runs the previous image on it. A superuser or a BYPASSRLS role would see
 * every tenant's rows.
 */
async function requireTenantSafeConnection(client: SqlExecutor): Promise<void> {
  const [role] = await client.query(
    "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user",
  );
  if (role === undefined || role.rolsuper !== false || role.rolbypassrls !== false) {
    throw new Error("Postgres storage must run as a role that row-level security applies to");
  }
  const [migrated] = await client.query("SELECT max(version) AS version FROM schema_migrations");
  const latest = Math.max(...postgresMigrations.map((migration) => migration.version));
  if (!(Number(migrated?.version) >= latest)) {
    throw new Error("Postgres storage schema is not migrated to the current version");
  }
}

/** One tenant's storage ports over a session that sets the tenant in every transaction. */
function tenantStorage(client: SqlSession) {
  return {
    ...createWorkspaceRecords(client),
    ...createRunHistory(client),
    ...createVersionedRecords(client),
    ...createKnowledgeBaseRecords(client),
    ...createKnowledgeRunRecords(client),
    ...createRunState(client),
    ...createRunListFields(client),
    ...createLexicalIndex(client),
    ...createUsageReads(client),
    ...createRecordArchiveRows(client),
    ...createSourceEvidenceKindOverrides(client),
    candidateKnowledgeVectorIndex: createVectorIndex(client),
    applications: createApplications(client),
    candidateRecords: createCandidateRecordAccess(client),
    idempotencyKeys: createIdempotencyKeys(client),
    knowledgeBaseOwners: createKnowledgeBaseOwners(client),
    recordErasure: createCandidateRecordErasure(client),
    organisationErasure: createOrganisationErasure(client),
    organisationPlans: createOrganisationPlans(client),
    creditLedger: createCreditLedger(client),
    creditPurchases: createCreditPurchases(client),
    spendPool: createSpendPool(client),
    modelCalls: createModelCallMeter(client),
    prepareCalls: createPrepareCallMeter(client),
    recordNames: createRecordNames(client),
    workspaceSettings: createWorkspaceSettings(client),
    consentLedger: createConsentLedger(client),
    contentScreening: createContentScreening(client),
    workJournalNotes: createWorkJournalNoteStore(client),
    agentTokens: createAgentTokenStore(client),
    agentConnectionCaps: createAgentConnectionCapStore(client),
    careerInterviewSessions: createCareerInterviewSessionStore(client),
    factSuggestions: createFactSuggestionStore(client),
    accomplishmentLedgers: createAccomplishmentLedgerStore(client),
    savedApplicationMaterial: createSavedApplicationMaterialStore(client),
    researchBriefs: createResearchBriefStore(client),
    passageVectors: createPassageVectorStore(client),
    reviewShares: createReviewShareStore(client),
    runSpans: createRunSpanStore(client),
    workspaceActivity: createWorkspaceActivityStore(client),
    appendAuditEvent: (input: AuditEventInput): Promise<AuditEvent> =>
      client.transaction((executor) => appendAuditEventRow(executor, input)),
    listAuditEvents: (workspaceId: string): Promise<readonly AuditEvent[]> =>
      listAuditEventRows(client, workspaceId),
    auditEvents: createAuditEventReads(client),
  };
}

/** One tenant's storage ports, borrowed from a shared pool: they have no close. */
export type PostgresTenantStorage = ReturnType<typeof tenantStorage>;

/** One connection pool that hands out any tenant's storage ports on demand. */
export interface PostgresTenancy {
  /**
   * Returns the tenant's ports over the shared pool. Every transaction sets the tenant first,
   * so row-level security confines its reads and writes to that tenant's rows.
   */
  readonly forTenant: (tenantId: string) => PostgresTenantStorage;
  /** Closes the shared pool, and with it every tenant's ports. */
  readonly close: () => Promise<void>;
}

/**
 * Opens one pool that serves many tenants (ADR 0011, D3). The pool never opens more than its
 * maximum connections however many tenants it serves, since a tenant is set per transaction,
 * not per connection.
 */
export async function openPostgresTenancy(
  options: PostgresSchemaOptions,
): Promise<PostgresTenancy> {
  return tenancyOver(
    createSqlPool({
      connectionString: options.connectionString,
      ...(options.schema === undefined ? {} : { schema: options.schema }),
      ...(options.maxConnections === undefined ? {} : { maxConnections: options.maxConnections }),
    }),
  );
}

/** The tenancy over an open pool, which it closes, also when the connection is refused. */
export async function tenancyOver(pool: SqlPool): Promise<PostgresTenancy> {
  try {
    await requireTenantSafeConnection(pool);
  } catch (error) {
    await pool.close();
    throw error;
  }
  return {
    forTenant: (tenantId) => tenantStorage(pool.forTenant(tenantId)),
    close: pool.close,
  };
}

/**
 * Opens one tenant's view of the Postgres storage ports over a pool of its own, which `close`
 * closes. Every transaction sets the tenant, so row-level security confines reads and writes to
 * that tenant's rows (ADR 0011, D3).
 */
export async function openPostgresStorage(options: PostgresStorageOptions) {
  const tenantId = requireTenantId(options.tenantId);
  const tenancy = await openPostgresTenancy(options);
  return { ...tenancy.forTenant(tenantId), close: tenancy.close };
}

export type PostgresStorage = Awaited<ReturnType<typeof openPostgresStorage>>;
