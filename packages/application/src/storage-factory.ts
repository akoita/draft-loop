import { AsyncLocalStorage } from "node:async_hooks";
import type { BlobStoragePort, WorkspaceHistoryStorage } from "@draft-loop/storage";

/** The storage a driver works on. The application holds ports only and never opens a database. */
export interface StorageFactory {
  /** Opens a workspace's history for reading and writing. */
  readonly open: (root: string) => Promise<WorkspaceHistoryStorage>;
  /** Where exported documents are written. */
  readonly exportBlobs: BlobStoragePort;
}

let defaultFactory: StorageFactory | undefined;

/** Sets the storage of a process that serves one place only, such as a test. */
export function setDefaultStorageFactory(factory: StorageFactory): void {
  defaultFactory = factory;
}

const activeFactory = new AsyncLocalStorage<StorageFactory>();

/**
 * The storage factory of the driver call in progress: the driver wraps its calls in
 * `withStorageFactory`, as it does for settings.
 */
export function storageFactory(): StorageFactory {
  const factory = activeFactory.getStore() ?? defaultFactory;
  if (factory === undefined) throw new Error("No workspace storage is configured.");
  return factory;
}

export function withStorageFactory<Result>(
  factory: StorageFactory,
  action: () => Promise<Result>,
): Promise<Result> {
  return activeFactory.run(factory, action);
}
