import { defaultApplicationId, normalizeApplicationName } from "@draft-loop/domain/application";
import {
  type ApplicationJobPage,
  type ApplicationJobSource,
  type ApplicationModelProfiles,
  applicationIdSchema,
  applicationJobSourceSchema,
  applicationModelProfilesSchema,
} from "@draft-loop/schemas/application";
import type { ApplicationFolderStoragePort } from "./application-folder-store.js";
import type { AuditEventInput } from "./ports/history.js";
import { StorageConflictError, StorageValidationError } from "./storage-errors.js";

export interface ApplicationStoreRecord {
  readonly workspaceId: string;
  readonly id: string;
  readonly name: string;
  readonly jobSource: ApplicationJobSource;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ApplicationStoreInput {
  readonly workspaceId: string;
  readonly id: string;
  readonly name: string;
  readonly jobSource: ApplicationJobSource;
  readonly createdAt: string;
}

export interface ApplicationBindingInput {
  readonly workspaceId: string;
  readonly applicationId: string;
  readonly createdAt: string;
}

export interface ApplicationRunSummary {
  readonly id: string;
  readonly state: string;
  readonly startedAt: string;
  readonly updatedAt: string;
}

export interface ApplicationExportSummary {
  readonly id: string;
  readonly runId: string;
  readonly format: string;
  readonly status: string;
  readonly createdAt: string;
}

export interface ApplicationBriefSummary {
  readonly briefId: string;
  readonly latestVersion: number;
  readonly status: string;
  readonly createdAt: string;
}

/** The run an application uses instead of its newest, as the person chose it. */
export interface ApplicationChosenRunRecord {
  readonly runId: string;
  readonly chosenAt: string;
  /** The person's reason, or null when they gave none. */
  readonly reason: string | null;
}

/** The longest reason a person can give for choosing a run. */
export const maximumChosenRunReasonLength = 500;

export interface ApplicationStoragePort extends ApplicationFolderStoragePort {
  /** A second application with the same id is a conflict; the default id is reserved. */
  readonly insertApplication: (input: ApplicationStoreInput) => Promise<ApplicationStoreRecord>;
  readonly getApplication: (
    workspaceId: string,
    applicationId: string,
  ) => Promise<ApplicationStoreRecord | undefined>;
  /** Stored applications only, oldest first; the derived default application is not included. */
  readonly listApplications: (workspaceId: string) => Promise<readonly ApplicationStoreRecord[]>;
  /** Idempotent for the same application; binding a run elsewhere is a conflict. */
  readonly bindRun: (input: ApplicationBindingInput & { readonly runId: string }) => Promise<void>;
  readonly bindBrief: (
    input: ApplicationBindingInput & { readonly briefId: string },
  ) => Promise<void>;
  /** The default application id when the run has no binding, such as every pre-migration run. */
  readonly applicationIdForRun: (workspaceId: string, runId: string) => Promise<string>;
  readonly applicationIdForBrief: (workspaceId: string, briefId: string) => Promise<string>;
  readonly listRuns: (
    workspaceId: string,
    applicationId: string,
  ) => Promise<readonly ApplicationRunSummary[]>;
  readonly listExports: (
    workspaceId: string,
    applicationId: string,
  ) => Promise<readonly ApplicationExportSummary[]>;
  readonly listBriefs: (
    workspaceId: string,
    applicationId: string,
  ) => Promise<readonly ApplicationBriefSummary[]>;
  /** Archives with `archivedAt`, or restores with `null`; idempotent either way. */
  readonly setArchived: (
    workspaceId: string,
    applicationId: string,
    archivedAt: string | null,
  ) => Promise<void>;
  /** When each archived application of the workspace was archived, by application id. */
  readonly listArchived: (workspaceId: string) => Promise<ReadonlyMap<string, string>>;
  /**
   * Renames an application. A created application's own row changes; the default application's
   * chosen name is stored beside it, since the default application itself is derived.
   */
  readonly renameApplication: (
    workspaceId: string,
    applicationId: string,
    name: string,
    updatedAt: string,
  ) => Promise<void>;
  /**
   * Keeps the text an approved job page gave when it was fetched, replacing an earlier fetch's
   * (#1812). Only a created application whose job is an approved URL has one.
   */
  readonly recordJobPage: (
    workspaceId: string,
    applicationId: string,
    page: ApplicationJobPage,
    updatedAt: string,
  ) => Promise<ApplicationStoreRecord>;
  /** Gives a created application a new job source, for a replaced job description. */
  readonly replaceJobSource: (
    workspaceId: string,
    applicationId: string,
    jobSource: ApplicationJobSource,
    updatedAt: string,
  ) => Promise<void>;
  /** The name a person gave the default application, or `undefined` before they chose one. */
  readonly getDefaultApplicationName: (workspaceId: string) => Promise<string | undefined>;
  /** Sets a created application's model pair, or clears it with `null`. */
  readonly setModelProfiles: (
    workspaceId: string,
    applicationId: string,
    modelProfiles: ApplicationModelProfiles | null,
    updatedAt: string,
  ) => Promise<void>;
  /** The application's own model pair, or `undefined` when it uses the workspace's. */
  readonly getModelProfiles: (
    workspaceId: string,
    applicationId: string,
  ) => Promise<ApplicationModelProfiles | undefined>;
  /**
   * Records the run whose draft the application uses, replacing any earlier choice, and its audit
   * event in the same transaction. The run must be one of the application's own runs; nothing
   * about any run changes.
   */
  readonly setChosenRun: (
    workspaceId: string,
    applicationId: string,
    chosen: ApplicationChosenRunRecord,
    auditEvent: AuditEventInput,
  ) => Promise<void>;
  /**
   * Clears the application's chosen run, appending the audit event built from it in the same
   * transaction. Resolves with the cleared choice, or `undefined` when there was none.
   */
  readonly clearChosenRun: (
    workspaceId: string,
    applicationId: string,
    auditEvent: (cleared: ApplicationChosenRunRecord) => AuditEventInput,
  ) => Promise<ApplicationChosenRunRecord | undefined>;
  /** The application's chosen run, or `undefined` while it uses its newest run. */
  readonly getChosenRun: (
    workspaceId: string,
    applicationId: string,
  ) => Promise<ApplicationChosenRunRecord | undefined>;
}

function text(row: Record<string, unknown>, column: string): string {
  const value = row[column];
  if (typeof value !== "string") throw new StorageValidationError(`Invalid stored ${column}`);
  return value;
}

/** The application's job source with the fetched page, refused unless it is an approved URL. */
export function jobSourceWithPage(
  record: ApplicationStoreRecord | undefined,
  applicationId: string,
  page: ApplicationJobPage,
): ApplicationJobSource {
  if (record === undefined) {
    throw new StorageValidationError(`Application ${applicationId} was not found`);
  }
  if (record.jobSource.kind !== "approved-url") {
    throw new StorageValidationError(`Application ${applicationId} has no approved job page`);
  }
  // The first copy stays once a later fetch differs: an expired page must not replace it (#2592).
  const { page: previous, firstPage: kept, ...source } = record.jobSource;
  const first = kept ?? (previous?.text === page.text ? undefined : previous);
  const firstPage = first === undefined || first.text === page.text ? {} : { firstPage: first };
  const parsed = applicationJobSourceSchema.safeParse({ ...source, page, ...firstPage });
  if (!parsed.success) throw new StorageValidationError("Invalid job page");
  return parsed.data;
}

export function applicationFromRow(row: Record<string, unknown>): ApplicationStoreRecord {
  const jobSource = applicationJobSourceSchema.safeParse(JSON.parse(text(row, "job_source_json")));
  if (!jobSource.success) throw new StorageValidationError("Invalid stored application job source");
  return {
    workspaceId: text(row, "workspace_id"),
    id: text(row, "application_id"),
    name: text(row, "name"),
    jobSource: jobSource.data,
    createdAt: text(row, "created_at"),
    updatedAt: text(row, "updated_at"),
  };
}
