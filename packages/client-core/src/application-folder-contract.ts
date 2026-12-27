/**
 * Bridge contract for the folders that group a workspace's applications on Home (#2283). A folder
 * crosses the bridge with its id, name, timestamps and how many applications it holds; moving an
 * application answers with the application's summary. Hosts without folders (the local-first
 * desktop) leave these capabilities out, and Home then shows no folder controls.
 */

export interface ApplicationFolderView {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** Applications in the folder, archived ones included. */
  readonly applicationCount: number;
}

export interface ApplicationFolderDeleteResult {
  readonly workspaceId: string;
  readonly folderId: string;
  /** Applications that went back to no folder; none is deleted. */
  readonly movedApplications: number;
}
