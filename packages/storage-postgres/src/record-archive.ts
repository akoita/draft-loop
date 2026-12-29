import { createHash } from "node:crypto";

import {
  type RecordArchiveEntry,
  type RecordArchiveManifest,
  type RecordArchiveTable,
  recordArchiveFormat,
  recordArchiveFormatVersion,
  recordArchiveManifestPath,
  recordArchiveManifestSchema,
  recordArchiveObjectPath,
  recordArchiveTablePath,
  recordArchiveTables,
} from "@draft-loop/schemas/record-archive";
import type { BlobReference, BlobStoragePort } from "@draft-loop/storage";
import { StorageSecurityError } from "@draft-loop/storage/errors";
import {
  type RecordArchive,
  RecordArchiveError,
  type RecordArchiveFile,
  type RecordArchiveKnowledgeScope,
  type RecordArchiveRequest,
  type RecordArchives,
} from "@draft-loop/storage/record-archive";

import { hostedWorkspaceReference, workspaceReferenceBlobs } from "./hosted-application-ports.js";
import type { PostgresTenantStorage } from "./postgres-storage.js";
import type { SqlExecutor, SqlRow, SqlSession } from "./sql-client.js";

/** What a row query is bound to: the record under its three ids, its runs and its bases. */
export interface RecordScope {
  readonly historyId: string;
  readonly workspaceReference: string;
  readonly workspaceId: string;
  readonly runIds: readonly string[];
  readonly knowledgeBaseIds: readonly string[];
}

const orchestrationPrefix = "draft-loop:orchestration:";

/**
 * Each table's rows of one record, in a stable order. Run-history tables are keyed by the history
 * id, settings by the driver's reference, ownership by the API's workspace id, the orchestrator's
 * run state by the record's run ids, and knowledge by the bases in the request's scope. Every query runs
 * in a transaction that sets the tenant, so row-level security confines it to that tenant.
 */
const tableQueries: Readonly<
  Record<RecordArchiveTable, (scope: RecordScope) => readonly [string, readonly unknown[]]>
> = {
  workspace_settings: (s) => [
    `SELECT * FROM workspace_settings WHERE workspace_ref = $1 ORDER BY name COLLATE "C"`,
    [s.workspaceReference],
  ],
  workspaces: (s) => ["SELECT * FROM workspaces WHERE id = $1", [s.historyId]],
  consent_events: (s) => [
    "SELECT * FROM consent_events WHERE workspace_id = $1 ORDER BY sequence",
    [s.historyId],
  ],
  writing_policy_versions: (s) => [
    "SELECT * FROM writing_policy_versions WHERE workspace_id = $1 ORDER BY created_at, policy_checksum",
    [s.historyId],
  ],
  canonical_candidate_profile_versions: (s) => [
    "SELECT * FROM canonical_candidate_profile_versions WHERE workspace_id = $1 ORDER BY profile_id, version",
    [s.historyId],
  ],
  opportunity_brief_versions: (s) => [
    "SELECT * FROM opportunity_brief_versions WHERE workspace_id = $1 ORDER BY brief_id, version",
    [s.historyId],
  ],
  applications: (s) => [
    "SELECT * FROM applications WHERE workspace_id = $1 ORDER BY application_id",
    [s.historyId],
  ],
  application_run_bindings: (s) => [
    "SELECT * FROM application_run_bindings WHERE workspace_id = $1 ORDER BY run_id",
    [s.historyId],
  ],
  application_brief_bindings: (s) => [
    "SELECT * FROM application_brief_bindings WHERE workspace_id = $1 ORDER BY brief_id",
    [s.historyId],
  ],
  application_archives: (s) => [
    "SELECT * FROM application_archives WHERE workspace_id = $1 ORDER BY application_id",
    [s.historyId],
  ],
  application_model_profiles: (s) => [
    "SELECT * FROM application_model_profiles WHERE workspace_id = $1 ORDER BY application_id",
    [s.historyId],
  ],
  application_chosen_runs: (s) => [
    "SELECT * FROM application_chosen_runs WHERE workspace_id = $1 ORDER BY application_id",
    [s.historyId],
  ],
  application_folders: (s) => [
    `SELECT * FROM application_folders WHERE workspace_id = $1 ORDER BY created_at, folder_id COLLATE "C"`,
    [s.historyId],
  ],
  application_folder_placements: (s) => [
    `SELECT * FROM application_folder_placements WHERE workspace_id = $1
     ORDER BY application_id COLLATE "C"`,
    [s.historyId],
  ],
  default_application_names: (s) => [
    "SELECT * FROM default_application_names WHERE workspace_id = $1",
    [s.historyId],
  ],
  context_snapshots: (s) => [
    "SELECT * FROM context_snapshots WHERE workspace_id = $1 ORDER BY created_at, id",
    [s.historyId],
  ],
  artifact_versions: (s) => [
    "SELECT * FROM artifact_versions WHERE workspace_id = $1 ORDER BY created_at, id",
    [s.historyId],
  ],
  runs: (s) => [
    "SELECT * FROM runs WHERE workspace_id = $1 ORDER BY started_at, id",
    [s.historyId],
  ],
  run_snapshots: (s) => [
    "SELECT * FROM run_snapshots WHERE workspace_id = $1 ORDER BY sequence",
    [s.historyId],
  ],
  rounds: (s) => [
    "SELECT * FROM rounds WHERE workspace_id = $1 ORDER BY run_id, number",
    [s.historyId],
  ],
  executions: (s) => [
    "SELECT * FROM executions WHERE workspace_id = $1 ORDER BY started_at, id",
    [s.historyId],
  ],
  findings: (s) => [
    "SELECT * FROM findings WHERE workspace_id = $1 ORDER BY created_at, id",
    [s.historyId],
  ],
  decisions: (s) => [
    "SELECT * FROM decisions WHERE workspace_id = $1 ORDER BY created_at, id",
    [s.historyId],
  ],
  exports: (s) => [
    "SELECT * FROM exports WHERE workspace_id = $1 ORDER BY created_at, id",
    [s.historyId],
  ],
  // The orchestrator's keys name a run: `run:<id>` and the run list's `list:<id>`, or
  // `<kind>:<id>:...` for its executions, artifacts and latest steps. Run ids are safe identifiers without a colon.
  run_state_entries: (s) => [
    `SELECT * FROM run_state_entries AS e
     WHERE EXISTS (
       SELECT 1 FROM unnest($1::text[]) AS r(id)
       WHERE e.key = $2 || 'run:' || r.id
         OR starts_with(e.key, $2 || 'execution:' || r.id || ':')
         OR starts_with(e.key, $2 || 'artifact:' || r.id || ':')
         OR starts_with(e.key, $2 || 'latest:' || r.id || ':')
         OR e.key = $2 || 'list:' || r.id
     )
     ORDER BY key COLLATE "C"`,
    [s.runIds, orchestrationPrefix],
  ],
  candidate_knowledge_retrieval_traces: (s) => [
    "SELECT * FROM candidate_knowledge_retrieval_traces WHERE workspace_id = $1 ORDER BY created_at, trace_id",
    [s.historyId],
  ],
  audit_events: (s) => [
    "SELECT * FROM audit_events WHERE workspace_id = $1 ORDER BY sequence",
    [s.historyId],
  ],
  knowledge_base_owners: (s) => [
    `SELECT * FROM knowledge_base_owners WHERE workspace_id = $1 ORDER BY knowledge_base_id COLLATE "C"`,
    [s.workspaceId],
  ],
  candidate_knowledge_bases: (s) => [
    `SELECT * FROM candidate_knowledge_bases WHERE id = ANY($1::text[]) ORDER BY id COLLATE "C"`,
    [s.knowledgeBaseIds],
  ],
  candidate_knowledge_sources: (s) => [
    `SELECT * FROM candidate_knowledge_sources WHERE candidate_knowledge_base_id = ANY($1::text[])
     ORDER BY created_at, id`,
    [s.knowledgeBaseIds],
  ],
  candidate_knowledge_source_versions: (s) => [
    `SELECT v.* FROM candidate_knowledge_source_versions AS v
     JOIN candidate_knowledge_sources AS s ON s.id = v.source_id
     WHERE s.candidate_knowledge_base_id = ANY($1::text[])
     ORDER BY v.source_id, v.version`,
    [s.knowledgeBaseIds],
  ],
  candidate_knowledge_managed_source_versions: (s) => [
    `SELECT m.* FROM candidate_knowledge_managed_source_versions AS m
     JOIN candidate_knowledge_sources AS s ON s.id = m.source_id
     WHERE s.candidate_knowledge_base_id = ANY($1::text[])
     ORDER BY m.version_id`,
    [s.knowledgeBaseIds],
  ],
  candidate_knowledge_source_sensitivity_rule_versions: (s) => [
    `SELECT * FROM candidate_knowledge_source_sensitivity_rule_versions
     WHERE knowledge_base_id = ANY($1::text[]) ORDER BY knowledge_base_id, version`,
    [s.knowledgeBaseIds],
  ],
  // Job sources are keyed by the history id and knowledge source versions by their base.
  content_screening_results: (s) => [
    `SELECT * FROM content_screening_results
     WHERE workspace_id = $1 OR knowledge_base_id = ANY($2::text[]) ORDER BY sequence`,
    [s.historyId, s.knowledgeBaseIds],
  ],
  content_screening_releases: (s) => [
    `SELECT l.* FROM content_screening_releases AS l
     JOIN content_screening_results AS r ON r.tenant_id = l.tenant_id AND r.id = l.result_id
     WHERE r.workspace_id = $1 OR r.knowledge_base_id = ANY($2::text[]) ORDER BY r.sequence`,
    [s.historyId, s.knowledgeBaseIds],
  ],
  // The work journal is keyed by the API's workspace id, like the record's base ownership.
  work_journal_intake: (s) => [
    "SELECT * FROM work_journal_intake WHERE workspace_id = $1",
    [s.workspaceId],
  ],
  work_journal_notes: (s) => [
    `SELECT * FROM work_journal_notes WHERE workspace_id = $1 ORDER BY created_at, id COLLATE "C"`,
    [s.workspaceId],
  ],
  work_journal_forgotten_keys: (s) => [
    `SELECT * FROM work_journal_forgotten_keys WHERE workspace_id = $1
     ORDER BY forgotten_at, dedupe_key COLLATE "C"`,
    [s.workspaceId],
  ],
  // Career interview sessions, keyed by the API's workspace id like the work journal.
  career_interview_sessions: (s) => [
    `SELECT * FROM career_interview_sessions WHERE workspace_id = $1
     ORDER BY created_at, id COLLATE "C"`,
    [s.workspaceId],
  ],
  // Suggested profile changes and the decisions on them, keyed like the interview's sessions.
  fact_suggestions: (s) => [
    `SELECT * FROM fact_suggestions WHERE workspace_id = $1 ORDER BY created_at, id COLLATE "C"`,
    [s.workspaceId],
  ],
  // Accomplishment ledger versions, keyed like the suggestions.
  accomplishment_ledger_versions: (s) => [
    `SELECT * FROM accomplishment_ledger_versions WHERE workspace_id = $1
     ORDER BY profile_id COLLATE "C", profile_version`,
    [s.workspaceId],
  ],
  // Saved cover letters and interview question sets, keyed like the career interview's sessions.
  application_material_drafts: (s) => [
    `SELECT * FROM application_material_drafts WHERE workspace_id = $1
     ORDER BY created_at, id COLLATE "C"`,
    [s.workspaceId],
  ], // Research briefs, keyed like the saved drafts.
  application_research_briefs: (s) => [
    `SELECT * FROM application_research_briefs WHERE workspace_id = $1
     ORDER BY created_at, id COLLATE "C"`,
    [s.workspaceId],
  ],
};

/** One table's query for a record, for readers that measure it rather than load it. */
export function recordArchiveTableQuery(table: RecordArchiveTable, scope: RecordScope) {
  return tableQueries[table](scope);
}

/** One record's rows of each table that has any, without the tenant column. */
export type RecordArchiveRows = ReadonlyMap<RecordArchiveTable, readonly SqlRow[]>;

/** A row's values as JSON keeps them: timestamps as ISO text, 64-bit integers as Postgres text. */
function archivedRow(row: SqlRow): SqlRow {
  const { tenant_id: _tenant, ...columns } = row;
  return Object.fromEntries(
    Object.entries(columns).map(([column, value]) => [
      column,
      value instanceof Date ? value.toISOString() : value,
    ]),
  );
}

async function readRows(
  executor: SqlExecutor,
  table: RecordArchiveTable,
  scope: RecordScope,
): Promise<readonly SqlRow[]> {
  const [text, parameters] = tableQueries[table](scope);
  return (await executor.query(text, parameters)).map(archivedRow);
}

export interface RecordRowsRequest {
  readonly historyId: string;
  readonly workspaceReference: string;
  readonly workspaceId: string;
  readonly knowledgeScope: RecordArchiveKnowledgeScope;
}

/** The knowledge bases a request's scope holds: the record's own, or every base of the tenant. */
async function scopedKnowledgeBaseIds(
  executor: SqlExecutor,
  scope: RecordRowsRequest,
  owners: readonly SqlRow[],
): Promise<string[]> {
  return scope.knowledgeScope === "tenant"
    ? (
        await executor.query(`SELECT id FROM candidate_knowledge_bases ORDER BY id COLLATE "C"`)
      ).map((row) => String(row.id))
    : owners.map((row) => String(row.knowledge_base_id));
}

/** A record under every id its tables are keyed by, without loading any of its rows. */
export async function recordScope(
  executor: SqlExecutor,
  request: RecordRowsRequest,
): Promise<RecordScope> {
  const runs = await executor.query("SELECT id FROM runs WHERE workspace_id = $1", [
    request.historyId,
  ]);
  const base: RecordScope = { ...request, runIds: [], knowledgeBaseIds: [] };
  const owners = await readRows(executor, "knowledge_base_owners", base);
  return {
    ...base,
    runIds: runs.map((row) => String(row.id)),
    knowledgeBaseIds: await scopedKnowledgeBaseIds(executor, request, owners),
  };
}

/**
 * The only tables a readable export is built from. Run history, such as saved run states, context
 * snapshots and traces, is most of a large account's rows and is never in the export, so it is
 * never read into memory.
 */
export const readableExportTables = [
  "workspaces",
  "consent_events",
  "canonical_candidate_profile_versions",
  "applications",
  "application_run_bindings",
  "exports",
  "candidate_knowledge_sources",
  "candidate_knowledge_source_versions",
  "candidate_knowledge_managed_source_versions",
  "work_journal_notes",
  "fact_suggestions",
  "application_material_drafts",
] as const satisfies readonly RecordArchiveTable[];

/** Every version holds the whole profile, and the export shows the latest alone. */
const latestProfileVersions = `SELECT DISTINCT ON (profile_id) * FROM canonical_candidate_profile_versions
  WHERE workspace_id = $1 ORDER BY profile_id, version DESC`;

/**
 * Reads one record's rows from one snapshot, so the files agree with each other: every archive
 * table for the record archive, or only what a readable export shows. The tenant session confines
 * every read to its tenant.
 */
export function createRecordArchiveRows(client: SqlSession) {
  return {
    readRecordArchiveRows: (scope: RecordRowsRequest): Promise<RecordArchiveRows> =>
      client.transaction(
        async (executor) => {
          const base: RecordScope = { ...scope, runIds: [], knowledgeBaseIds: [] };
          const runs = await readRows(executor, "runs", base);
          const owners = await readRows(executor, "knowledge_base_owners", base);
          const full: RecordScope = {
            ...base,
            runIds: runs.map((row) => String(row.id)),
            knowledgeBaseIds: await scopedKnowledgeBaseIds(executor, scope, owners),
          };
          const rows = new Map<RecordArchiveTable, readonly SqlRow[]>();
          for (const table of recordArchiveTables) {
            const tableRows =
              table === "runs"
                ? runs
                : table === "knowledge_base_owners"
                  ? owners
                  : await readRows(executor, table, full);
            if (tableRows.length > 0) rows.set(table, tableRows);
          }
          return rows;
        },
        { readOnlySnapshot: true },
      ),
    readReadableExportRows: (scope: RecordRowsRequest): Promise<RecordArchiveRows> =>
      client.transaction(
        async (executor) => {
          const base: RecordScope = { ...scope, runIds: [], knowledgeBaseIds: [] };
          const owners = await readRows(executor, "knowledge_base_owners", base);
          const full: RecordScope = {
            ...base,
            knowledgeBaseIds: await scopedKnowledgeBaseIds(executor, scope, owners),
          };
          const rows = new Map<RecordArchiveTable, readonly SqlRow[]>();
          for (const table of readableExportTables) {
            const tableRows =
              table === "canonical_candidate_profile_versions"
                ? (await executor.query(latestProfileVersions, [scope.historyId])).map(archivedRow)
                : await readRows(executor, table, full);
            if (tableRows.length > 0) rows.set(table, tableRows);
          }
          return rows;
        },
        { readOnlySnapshot: true },
      ),
  };
}

/**
 * Columns that describe how the service stores a row rather than what it holds: the tenant's
 * storage locations, counters shared by every tenant, and the audit log's hash chain. A person's
 * archive leaves them out, so it reveals neither the storage layout nor how busy the service is.
 */
const internalColumns: ReadonlySet<string> = new Set([
  "sequence",
  "workspace_ref",
  "blob_location",
  "output_path",
  "previous_event_checksum",
  "event_checksum",
]);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/**
 * A row as the person's archive shows it: without internal columns, and with the tenant's storage
 * prefix taken out of every text value, so stored paths read relative to the account and the
 * tenant id never appears. A payload whose text held such a path no longer matches its recorded
 * checksum; the manifest's checksums cover the files as written.
 */
function publicRows(tenantId: string): (row: SqlRow) => SqlRow {
  const prefix = new RegExp(`/?tenants/${escapeRegExp(tenantId)}/`, "gu");
  const scrub = (value: unknown): unknown => {
    if (typeof value === "string") return value.replace(prefix, "").replaceAll(tenantId, "account");
    if (Array.isArray(value)) return value.map(scrub);
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, scrub(inner)]));
    }
    return value;
  };
  return (row) =>
    Object.fromEntries(
      Object.entries(row)
        .filter(([column]) => !internalColumns.has(column))
        .map(([column, value]) => [column, scrub(value)]),
    );
}

/** Where an object's bytes are read from and what they must still be. */
export interface ArchiveObject {
  readonly blobs: BlobStoragePort;
  readonly reference: BlobReference;
}

function sha256(content: Uint8Array): string {
  return createHash("sha256").update(content).digest("hex");
}

function payloadField(row: SqlRow, name: string): unknown {
  if (typeof row.payload_json !== "string") return undefined;
  try {
    const payload: unknown = JSON.parse(row.payload_json);
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return undefined;
    return (payload as Readonly<Record<string, unknown>>)[name];
  } catch {
    return undefined;
  }
}

export const integrityFailure = () =>
  new RecordArchiveError(
    "object_integrity",
    "A stored source or exported document is missing or no longer matches its recorded checksum.",
  );

/**
 * Every object the rows reference, by checksum: each managed source version's bytes, and each
 * completed export whose checksum and size were recorded. An export without a recorded size cannot
 * be checked by reference, so only its row is archived, as the export routes do. An export stored
 * outside this record's workspace reference fails closed.
 */
function referencedObjects(
  rows: RecordArchiveRows,
  blobs: BlobStoragePort,
  exportBlobs: BlobStoragePort,
  workspaceReference: string,
): Map<string, ArchiveObject> {
  const objects = new Map<string, ArchiveObject>();
  const add = (store: BlobStoragePort, reference: BlobReference) => {
    const existing = objects.get(reference.checksum);
    if (existing !== undefined && existing.reference.sizeBytes !== reference.sizeBytes) {
      throw integrityFailure();
    }
    if (existing === undefined) objects.set(reference.checksum, { blobs: store, reference });
  };

  const versions = new Map(
    (rows.get("candidate_knowledge_source_versions") ?? []).map((row) => [String(row.id), row]),
  );
  for (const managed of rows.get("candidate_knowledge_managed_source_versions") ?? []) {
    const version = versions.get(String(managed.version_id));
    if (version === undefined) throw integrityFailure();
    add(blobs, {
      location: String(managed.blob_location),
      checksum: String(version.checksum),
      sizeBytes: Number(version.size_bytes),
    });
  }

  for (const row of rows.get("exports") ?? []) {
    const sizeBytes = payloadField(row, "sizeBytes");
    if (
      row.status !== "completed" ||
      typeof row.output_path !== "string" ||
      typeof row.output_checksum !== "string" ||
      typeof sizeBytes !== "number"
    ) {
      continue;
    }
    if (!row.output_path.startsWith(`${workspaceReference}/`)) {
      throw new StorageSecurityError("An export is stored outside its record's workspace.");
    }
    add(exportBlobs, {
      location: row.output_path,
      checksum: row.output_checksum,
      sizeBytes,
    });
  }
  return objects;
}

export async function readChecked(object: ArchiveObject): Promise<Uint8Array> {
  const content = await object.blobs.get(object.reference);
  if (
    content === undefined ||
    content.byteLength !== object.reference.sizeBytes ||
    sha256(content) !== object.reference.checksum
  ) {
    throw integrityFailure();
  }
  return content;
}

/** Stored files read at once: enough to hide each read's round trips, few enough to hold in memory. */
const objectReadConcurrency = 4;

/** Checks that every object exists with its recorded bytes, a few at a time, or fails closed. */
export async function requireObjects(objects: readonly ArchiveObject[]): Promise<void> {
  const waiting = [...objects];
  const check = async (): Promise<void> => {
    for (let object = waiting.shift(); object !== undefined; object = waiting.shift()) {
      if (!(await object.blobs.exists(object.reference))) {
        waiting.length = 0;
        throw integrityFailure();
      }
    }
  };
  await Promise.all(Array.from({ length: objectReadConcurrency }, check));
}

/** Loads items in order, a few ahead of the one being consumed. */
export async function* readAhead<Item, Result>(
  items: readonly Item[],
  load: (item: Item) => Promise<Result>,
): AsyncGenerator<Result> {
  const loading: Promise<Result>[] = [];
  let next = 0;
  while (next < items.length || loading.length > 0) {
    while (next < items.length && loading.length < objectReadConcurrency) {
      const result = load(items[next] as Item);
      // A failure is thrown when its turn comes; until then it must not count as unhandled.
      result.catch(() => undefined);
      loading.push(result);
      next += 1;
    }
    yield await (loading.shift() as Promise<Result>);
  }
}

export interface PostgresRecordArchivesOptions {
  /** One tenant's storage, borrowed. */
  readonly storage: PostgresTenantStorage;
  /** The tenant the storage was opened for. */
  readonly tenantId: string;
  /** The tenant's blob storage: managed source bytes and exported documents. */
  readonly blobs: BlobStoragePort;
  readonly now?: () => Date;
}

const encoder = new TextEncoder();

/**
 * Record archives over one tenant's Postgres rows and blob objects (ADR 0011, D7). Preparing reads
 * every row of the record from one snapshot and checks each object it references, so a missing or
 * changed object fails before anything is sent. The files then stream one at a time: table files
 * from the prepared rows, objects read and checked again as they are reached.
 */
export function openPostgresRecordArchives(options: PostgresRecordArchivesOptions): RecordArchives {
  const { storage, tenantId, blobs } = options;
  const exportBlobs = workspaceReferenceBlobs(blobs);
  const now = options.now ?? (() => new Date());
  return {
    prepare: async (request: RecordArchiveRequest): Promise<RecordArchive> => {
      const workspaceReference = hostedWorkspaceReference(tenantId, request.workspaceId);
      const rows = await storage.readRecordArchiveRows({
        historyId: request.historyId,
        workspaceReference,
        workspaceId: request.workspaceId,
        knowledgeScope: request.knowledgeScope,
      });
      const tableFiles = new Map<string, Uint8Array>();
      const entries: RecordArchiveEntry[] = [];
      const publicRow = publicRows(tenantId);
      for (const [table, tableRows] of rows) {
        const content = encoder.encode(
          `${JSON.stringify({ table, rows: tableRows.map(publicRow) }, null, 2)}\n`,
        );
        const path = recordArchiveTablePath(table);
        tableFiles.set(path, content);
        entries.push({
          kind: "table",
          path,
          table,
          sha256: sha256(content),
          sizeBytes: content.byteLength,
        });
      }
      const objects = referencedObjects(rows, blobs, exportBlobs, workspaceReference);
      await requireObjects([...objects.values()]);
      const objectsByPath = new Map<string, ArchiveObject>();
      for (const [checksum, object] of objects) {
        const path = recordArchiveObjectPath(checksum);
        objectsByPath.set(path, object);
        entries.push({
          kind: "object",
          path,
          sha256: checksum,
          sizeBytes: object.reference.sizeBytes,
        });
      }
      const manifest: RecordArchiveManifest = recordArchiveManifestSchema.parse({
        format: recordArchiveFormat,
        formatVersion: recordArchiveFormatVersion,
        createdAt: now().toISOString(),
        record: { workspaceId: request.workspaceId },
        entries,
      });
      const manifestContent = encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`);
      return {
        manifest,
        manifestSha256: sha256(manifestContent),
        files: async function* (): AsyncGenerator<RecordArchiveFile> {
          yield { path: recordArchiveManifestPath, content: manifestContent };
          yield* readAhead(manifest.entries, async (entry) => {
            const table = tableFiles.get(entry.path);
            if (table !== undefined) return { path: entry.path, content: table };
            const object = objectsByPath.get(entry.path);
            if (object === undefined) throw integrityFailure();
            return { path: entry.path, content: await readChecked(object) };
          });
        },
      };
    },
  };
}
