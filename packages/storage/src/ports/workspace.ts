import type { WorkflowState } from "@draft-loop/domain";
import type { ApplicationStoragePort } from "../application-store.js";

export interface StoragePort {
  readonly get: (key: string) => Promise<string | undefined>;
  readonly set: (key: string, value: string) => Promise<void>;
}

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue =
  | JsonPrimitive
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export interface WorkspaceRecord {
  readonly id: string;
  readonly state: WorkflowState;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Workspace records, the root every other record belongs to. */
export interface WorkspaceStoragePort {
  readonly saveWorkspace: (record: WorkspaceRecord) => Promise<void>;
  readonly getWorkspace: (id: string) => Promise<WorkspaceRecord | undefined>;
}

/** A store its caller opened and must release once done. */
export interface ClosableStoragePort {
  readonly close: () => Promise<void>;
}

/** A workspace's applications and their run and brief bindings. */
export interface WorkspaceApplicationsStoragePort {
  readonly applications: ApplicationStoragePort;
}
