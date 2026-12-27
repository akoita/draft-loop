/**
 * Application folders (#2281). A folder is a named section of a workspace's
 * applications; a placement puts one application in one folder. The default application is
 * derived, so placements key on the application id alone, as archives do.
 */

import {
  applicationFolderLimit,
  applicationFolderNameKey,
  isApplicationFolderId,
  normalizeApplicationFolderName,
} from "@draft-loop/domain/application-folder";
import { StorageValidationError } from "./storage-errors.js";

export interface ApplicationFolderRecord {
  readonly workspaceId: string;
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ApplicationFolderInput {
  readonly workspaceId: string;
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
}

export interface ApplicationFolderStoragePort {
  /** The workspace's folders, oldest first. */
  readonly listFolders: (workspaceId: string) => Promise<readonly ApplicationFolderRecord[]>;
  /** A name that collides with another folder's, ignoring case and accents, is a conflict. */
  readonly createFolder: (input: ApplicationFolderInput) => Promise<ApplicationFolderRecord>;
  readonly renameFolder: (
    workspaceId: string,
    folderId: string,
    name: string,
    updatedAt: string,
  ) => Promise<ApplicationFolderRecord>;
  /** Deletes the folder and its placements; its applications go back to no folder. */
  readonly deleteFolder: (
    workspaceId: string,
    folderId: string,
  ) => Promise<{ readonly movedApplications: number }>;
  /** Puts an application in a folder, or in none with `null`; idempotent. */
  readonly setApplicationFolder: (
    workspaceId: string,
    applicationId: string,
    folderId: string | null,
    placedAt: string,
  ) => Promise<void>;
  /** The folder of each placed application, by application id. */
  readonly listFolderPlacements: (workspaceId: string) => Promise<ReadonlyMap<string, string>>;
}

function text(row: Record<string, unknown>, column: string): string {
  const value = row[column];
  if (typeof value !== "string") throw new StorageValidationError(`Invalid stored ${column}`);
  return value;
}

export function applicationFolderFromRow(row: Record<string, unknown>): ApplicationFolderRecord {
  return {
    workspaceId: text(row, "workspace_id"),
    id: text(row, "folder_id"),
    name: text(row, "name"),
    createdAt: text(row, "created_at"),
    updatedAt: text(row, "updated_at"),
  };
}

/** The checked name and its collision key, or a validation error a person can read. */
export function checkedFolderName(name: string): { readonly name: string; readonly key: string } {
  try {
    return { name: normalizeApplicationFolderName(name), key: applicationFolderNameKey(name) };
  } catch (error) {
    throw new StorageValidationError((error as Error).message);
  }
}

export function requireFolderId(folderId: string): string {
  if (!isApplicationFolderId(folderId)) {
    throw new StorageValidationError("Folder id must be fld_ and 8 to 64 characters");
  }
  return folderId;
}

export function requireWorkspaceIdentifier(value: string, field: string): string {
  if (value.trim() === "") throw new StorageValidationError(`${field} must not be empty`);
  return value;
}

export const folderNameConflictMessage = "A folder with this name already exists";
export const folderLimitMessage = `A workspace can hold at most ${applicationFolderLimit} folders`;
export const folderNotFoundMessage = (folderId: string) => `Folder ${folderId} was not found`;
