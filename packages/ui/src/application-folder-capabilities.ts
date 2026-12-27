/**
 * What Home can do with folders. A host without them gets no folder controls.
 */
import type { ApplicationSummaryView } from "./application-contract.js";
import type {
  ApplicationFolderDeleteResult,
  ApplicationFolderView,
} from "./application-folder-contract.js";

export interface ApplicationFolderCapabilities {
  readonly listFolders: (workspaceId: string) => Promise<readonly ApplicationFolderView[]>;
  readonly createFolder: (workspaceId: string, name: string) => Promise<ApplicationFolderView>;
  readonly renameFolder: (
    workspaceId: string,
    folderId: string,
    name: string,
  ) => Promise<ApplicationFolderView>;
  /** Deletes the folder; its applications go back to no folder. */
  readonly deleteFolder: (
    workspaceId: string,
    folderId: string,
  ) => Promise<ApplicationFolderDeleteResult>;
  /** Puts an application in a folder, or in none with `null`. */
  readonly moveApplication: (
    workspaceId: string,
    applicationId: string,
    folderId: string | null,
  ) => Promise<ApplicationSummaryView>;
}
