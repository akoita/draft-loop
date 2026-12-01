import type { ApiClient } from "@draft-loop/client-core/api-client";
import type { ApplicationSummaryView } from "@draft-loop/client-core/application-contract";
import {
  applicationsByActivity,
  homeApplications,
} from "@draft-loop/client-core/application-list-model";
import { applicationSummary } from "@draft-loop/client-core/application-summary";
import { type FolderSection, folderSections } from "@draft-loop/client-core/home-folder-model";

/** One of the member's workspaces with its applications in Home's folder sections. */
export interface PhoneWorkspace {
  readonly id: string;
  readonly name?: string;
  readonly sections: readonly FolderSection[];
  readonly count: number;
}

/**
 * The applications the web's Home lists, read-only: the same filter, order and folder sections,
 * without archived ones. One workspace for most members; each is read in turn.
 */
export async function loadApplications(client: ApiClient): Promise<readonly PhoneWorkspace[]> {
  const { workspaces } = await client.call("GET /v1/workspaces", {});
  return Promise.all(
    workspaces.map(async (workspace) => {
      const path = { workspaceId: workspace.id };
      const [{ applications }, { folders }] = await Promise.all([
        client.call("GET /v1/workspaces/{workspaceId}/applications", { path }),
        client.call("GET /v1/workspaces/{workspaceId}/application-folders", { path }),
      ]);
      const listed: readonly ApplicationSummaryView[] = applicationsByActivity(
        homeApplications(applications.map(applicationSummary)).filter(
          (application) => application.archivedAt === null,
        ),
      );
      return {
        id: workspace.id,
        ...(workspace.name === undefined ? {} : { name: workspace.name }),
        sections: folderSections(listed, folders, false),
        count: listed.length,
      };
    }),
  );
}
