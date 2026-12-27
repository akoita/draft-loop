import type { ApiClient } from "@draft-loop/client-core/api-client";
import { applicationSummary } from "@draft-loop/client-core/application-summary";
import type { ApplicationFolderCapabilities } from "@draft-loop/ui/native";

import type { HostCall } from "./host-call.js";

/** Home's folders (#2282) over `/application-folders`. */
export function createApplicationFolders(
  client: ApiClient,
  call: HostCall,
): ApplicationFolderCapabilities {
  return {
    listFolders: (workspaceId) =>
      call("application-folder.list", async () => {
        const { folders } = await client.call(
          "GET /v1/workspaces/{workspaceId}/application-folders",
          { path: { workspaceId } },
        );
        return folders;
      }),
    createFolder: (workspaceId, name) =>
      call("application-folder.create", () =>
        client.call("POST /v1/workspaces/{workspaceId}/application-folders", {
          path: { workspaceId },
          body: { name },
        }),
      ),
    renameFolder: (workspaceId, folderId, name) =>
      call("application-folder.rename", () =>
        client.call("PATCH /v1/workspaces/{workspaceId}/application-folders/{folderId}", {
          path: { workspaceId, folderId },
          body: { name },
        }),
      ),
    deleteFolder: (workspaceId, folderId) =>
      call("application-folder.delete", async () => ({
        workspaceId,
        ...(await client.call(
          "DELETE /v1/workspaces/{workspaceId}/application-folders/{folderId}",
          { path: { workspaceId, folderId } },
        )),
      })),
    moveApplication: (workspaceId, applicationId, folderId) =>
      call("application.move", async () =>
        applicationSummary(
          await client.call("PATCH /v1/workspaces/{workspaceId}/applications/{applicationId}", {
            path: { workspaceId, applicationId },
            body: { folderId },
          }),
        ),
      ),
  };
}
