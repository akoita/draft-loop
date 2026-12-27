import { AsyncLocalStorage } from "node:async_hooks";
import { readFile } from "node:fs/promises";

import { CliUserError } from "./cli-user-error.js";
import { ensureFile } from "./workspace-paths.js";

/**
 * The job description file a workspace may name. A hosted workspace has none: its job comes from a
 * reviewed brief.
 */
export interface WorkspaceFilesPort {
  /**
   * Whether the workspace keeps files of its own. Without them, an application's pasted job text
   * is kept in the application's record instead of a file beside the history.
   */
  readonly keepsFiles: boolean;
  readonly requireJobDescription: (path: string) => Promise<void>;
  /** The trimmed job description; refuses an empty one. */
  readonly readJobDescription: (path: string) => Promise<string>;
}

export const localWorkspaceFiles: WorkspaceFilesPort = {
  keepsFiles: true,
  requireJobDescription: (path) => ensureFile(path, "Job description"),
  readJobDescription: async (path) => {
    await ensureFile(path, "Job description");
    const content = (await readFile(path, "utf8")).trim();
    if (content === "") throw new CliUserError("The job description is empty.");
    return content;
  },
};

/** A workspace without local files, as the hosted service keeps them. */
export const noWorkspaceFiles: WorkspaceFilesPort = {
  keepsFiles: false,
  requireJobDescription: async () => undefined,
  readJobDescription: async () => {
    throw new CliUserError(
      "This workspace has no job description file; start the run from a reviewed job brief.",
    );
  },
};

const activeFiles = new AsyncLocalStorage<WorkspaceFilesPort>();

/** The workspace files of the driver call in progress; local files unless a driver says otherwise. */
export function workspaceFiles(): WorkspaceFilesPort {
  return activeFiles.getStore() ?? localWorkspaceFiles;
}

export function withWorkspaceFiles<Result>(
  files: WorkspaceFilesPort,
  action: () => Promise<Result>,
): Promise<Result> {
  return activeFiles.run(files, action);
}
