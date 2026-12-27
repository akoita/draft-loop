import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, relative, resolve, sep } from "node:path";
import { createCandidateKnowledgeSource } from "@draft-loop/domain";
import { ingestFile } from "@draft-loop/ingestion";
import type { BlobStoragePort, WorkspaceHistoryStorage } from "@draft-loop/storage";
import { createFilesystemBlobStorage } from "@draft-loop/storage/blobs";
import type { CandidateKnowledgeStoreHandle } from "@draft-loop/storage/knowledge-store";
import { candidateKnowledgeRunOperations } from "@draft-loop/storage/run-knowledge-store";
import {
  hostedWorkspaceHistory,
  openPostgresCandidateKnowledgeStore,
  type PostgresTenantStorage,
} from "@draft-loop/storage-postgres";
import { openEmbeddedTenancy } from "@draft-loop/storage-postgres/embedded";
import type { ApplicationDriver } from "./index.js";
import { createCandidateKnowledgeStoreService } from "./knowledge-base.js";
import { setDefaultKnowledgeStoreOpener } from "./knowledge-store-opener.js";
import { createLocalApplicationDriver, type LocalApplicationDriverOptions } from "./local.js";
import { setDefaultStorageFactory } from "./local-storage-factory.js";
import {
  localWorkspaceFiles,
  type WorkspaceFilesPort,
  withWorkspaceFiles,
} from "./workspace-files.js";

/*
 * The server's storage for a test, on the Postgres that runs in this process. Importing this
 * module makes it the storage every call in the file uses. A test keeps addressing workspaces and
 * knowledge stores by folders of its own temporary directory; each such directory is one tenant,
 * so tests never see each other's rows.
 */
const tenancy = await openEmbeddedTenancy();

/** Closes the database, which otherwise keeps a command that is not a test run from ending. */
export const closeTestStorage = tenancy.close;

const tenants = new Map<string, PostgresTenantStorage>();
const storeIds = new Map<string, string>();
const contents = new Map<string, Uint8Array>();

function tenantFor(path: string): PostgresTenantStorage {
  const directory = relative(resolve(tmpdir()), resolve(path)).split(sep)[0] || "root";
  let tenant = tenants.get(directory);
  if (tenant === undefined) {
    tenant = tenancy.forTenant(`t-${tenants.size}`);
    tenants.set(directory, tenant);
  }
  return tenant;
}

/** Managed source bytes, kept by location as a bucket keeps objects by key. */
const sourceBytes: BlobStoragePort = {
  put: async (location, content) => {
    contents.set(location, content);
    return { location, checksum: "", sizeBytes: content.byteLength };
  },
  get: async ({ location }) => contents.get(location),
  exists: async ({ location }) => contents.has(location),
  delete: async ({ location }) => contents.delete(location),
};

export type TestHistory = Omit<PostgresTenantStorage, keyof WorkspaceHistoryStorage> &
  WorkspaceHistoryStorage;

/** The run history of the workspace at `path`; closing it leaves the storage open. */
export function openTestHistory(path: string): TestHistory {
  const storage = tenantFor(path);
  return { ...storage, ...hostedWorkspaceHistory(storage) };
}

export async function openTestKnowledgeStore(
  storeRoot: string,
): Promise<CandidateKnowledgeStoreHandle> {
  const storeId = storeIds.get(resolve(storeRoot));
  if (storeId === undefined) throw new Error(`No knowledge store at ${storeRoot}.`);
  const storage = tenantFor(storeRoot);
  const store = await openPostgresCandidateKnowledgeStore({ storage, blobs: sourceBytes, storeId });
  // A plain object, so a test can wrap one operation with a spread.
  return {
    ...Object.fromEntries(candidateKnowledgeRunOperations.map((name) => [name, store[name]])),
    descriptor: store.descriptor,
    getCandidateKnowledgeBase: storage.getCandidateKnowledgeBase,
    appendCandidateKnowledgeSourceSensitivityRules:
      storage.appendCandidateKnowledgeSourceSensitivityRules,
  } as unknown as CandidateKnowledgeStoreHandle;
}

setDefaultStorageFactory({
  open: async (root) => openTestHistory(root),
  exportBlobs: createFilesystemBlobStorage(),
});
setDefaultKnowledgeStoreOpener(openTestKnowledgeStore);

export interface TestKnowledgeOptions {
  readonly generateId?: () => string;
  readonly now?: () => string;
  readonly open?: typeof openTestKnowledgeStore;
}

/** Fills a knowledge store from files as the server's intake does, and reads it as a run does. */
export function createTestKnowledge(options: TestKnowledgeOptions = {}) {
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? randomUUID;
  const { createKnowledgeSelectionSnapshot, queryCandidateKnowledge, ...service } =
    createCandidateKnowledgeStoreService({ ...options, now, generateId });

  async function record(
    storage: PostgresTenantStorage,
    ids: { knowledgeBaseId: string; sourceId: string; versionId: string },
    bytes: Uint8Array,
    recordedAt: string,
  ) {
    contents.set(ids.versionId, bytes);
    await storage.recordManagedCandidateKnowledgeSourceVersion({
      ...ids,
      location: ids.versionId,
      recordedAt,
    });
  }

  async function read(sourcePath: string) {
    const { source } = await ingestFile({ path: sourcePath });
    if (source === null) throw new Error(`${sourcePath} cannot be read.`);
    const { mediaType, checksum, sizeBytes } = source;
    return { bytes: new Uint8Array(await readFile(sourcePath)), mediaType, checksum, sizeBytes };
  }

  async function addSource(command: {
    storeRoot: string;
    knowledgeBaseId: string;
    displayName: string;
    bytes: Uint8Array;
    mediaType: string;
    checksum: string;
    sizeBytes: number;
  }) {
    const { storeRoot, knowledgeBaseId, displayName, bytes, ...file } = command;
    const storage = tenantFor(storeRoot);
    const sourceId = generateId();
    const versionId = generateId();
    const createdAt = now();
    const { source, version } = await storage.createCandidateKnowledgeSource(
      createCandidateKnowledgeSource(
        sourceId,
        { knowledgeBaseId, kind: "file", displayName },
        createdAt,
      ),
      { id: versionId, ...file, createdAt },
    );
    await record(storage, { knowledgeBaseId, sourceId, versionId }, bytes, createdAt);
    return { source, versions: [version], created: true };
  }

  return {
    createKnowledgeSelectionSnapshot,
    queryCandidateKnowledge,
    createCandidateKnowledgeQueryBatch: service.createCandidateKnowledgeQueryBatch,
    rebuildCandidateKnowledgeLexicalIndexes: service.rebuildCandidateKnowledgeLexicalIndexes,

    initializeStore: async (command: { storeRoot: string; displayName?: string }) => {
      const storage = tenantFor(command.storeRoot);
      const createdAt = now();
      const store = await storage.createCandidateKnowledgeStore({
        schemaVersion: 1,
        id: generateId(),
        createdAt,
      });
      storeIds.set(resolve(command.storeRoot), store.id);
      const base = await storage.createCandidateKnowledgeBase({
        id: generateId(),
        displayName: command.displayName ?? "Career knowledge",
        isDefault: false,
        createdAt,
      });
      return { store, knowledgeBases: [base] };
    },

    createKnowledgeBase: (command: { storeRoot: string; displayName: string }) =>
      tenantFor(command.storeRoot).createCandidateKnowledgeBase({
        id: generateId(),
        displayName: command.displayName,
        isDefault: false,
        createdAt: now(),
      }),

    addSource,

    importKnowledgeSourceFile: async (command: {
      storeRoot: string;
      knowledgeBaseId: string;
      sourcePath: string;
      displayName?: string;
    }) => {
      const { sourcePath, ...target } = command;
      return addSource({
        displayName: basename(sourcePath),
        ...target,
        ...(await read(sourcePath)),
      });
    },

    appendKnowledgeSourceFileVersion: async (command: {
      storeRoot: string;
      knowledgeBaseId: string;
      sourceId: string;
      sourcePath: string;
    }) => {
      const { knowledgeBaseId, sourceId, sourcePath } = command;
      const storage = tenantFor(command.storeRoot);
      const { bytes, ...file } = await read(sourcePath);
      const versionId = generateId();
      const createdAt = now();
      await storage.appendCandidateKnowledgeSourceVersion(knowledgeBaseId, sourceId, {
        id: versionId,
        ...file,
        createdAt,
      });
      await record(storage, { knowledgeBaseId, sourceId, versionId }, bytes, createdAt);
      return {
        source: await storage.getCandidateKnowledgeSource(knowledgeBaseId, sourceId),
        versions: await storage.listCandidateKnowledgeSourceVersions(knowledgeBaseId, sourceId),
        created: true,
      };
    },
  };
}

/** Workspace files as a server run sees them: the job description, and no evidence folder. */
const jobFileOnly: WorkspaceFilesPort = { ...localWorkspaceFiles, listSourceFiles: async () => [] };

/**
 * The application driver over the server's storage. A test still names an evidence folder when it
 * initializes a workspace; its files become the sources of a knowledge base the workspace selects,
 * which is where a server run takes its evidence from.
 */
export function createTestApplicationDriver(
  options?: LocalApplicationDriverOptions,
): ApplicationDriver {
  const driver = createLocalApplicationDriver(options);
  const methods = Object.entries(driver).map(([name, method]) => [
    name,
    typeof method === "function"
      ? (...parameters: readonly unknown[]) =>
          withWorkspaceFiles(jobFileOnly, () => Promise.resolve(method.apply(driver, parameters)))
      : method,
  ]);
  const served = Object.fromEntries(methods) as ApplicationDriver;
  return {
    ...served,
    initialize: async (command, io) => {
      const workspace = await served.initialize(command, io);
      const files = await localWorkspaceFiles.listSourceFiles(
        resolve(command.root, command.sources),
      );
      if (files.length === 0) return workspace;
      const knowledge = createTestKnowledge();
      const storeRoot = resolve(command.root, "test-knowledge");
      const { store, knowledgeBases } = await knowledge.initializeStore({ storeRoot });
      const knowledgeBaseId = knowledgeBases[0]?.id ?? "";
      for (const sourcePath of files) {
        await knowledge.importKnowledgeSourceFile({ storeRoot, knowledgeBaseId, sourcePath });
      }
      return served.configureKnowledgeSelection(
        { root: command.root, entries: [{ storeRoot, storeId: store.id, knowledgeBaseId }] },
        { write: () => undefined },
      );
    },
  };
}
