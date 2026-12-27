import type { ApiSchemas } from "@draft-loop/client-core/api-client";
import { describe, expect, it } from "vitest";

import { createApplicationFolders } from "./application-folder-host.js";
import { hostOver } from "./host-test-support.js";

const workspaceId = "owner";
const folder = {
  id: "fld_fintech0001",
  name: "Fintech",
  createdAt: "2026-11-06T00:00:00.000Z",
  updatedAt: "2026-11-06T00:00:00.000Z",
  applicationCount: 1,
};
const moved: ApiSchemas["Application"] = {
  id: "app-ledger",
  name: "Example Ledger platform engineer",
  nameChosen: true,
  status: "drafting",
  isDefault: false,
  jobMissing: false,
  archivedAt: null,
  folderId: folder.id,
  createdAt: "2026-10-23T00:00:00.000Z",
  updatedAt: "2026-10-23T00:00:00.000Z",
  briefs: [],
  runs: [],
  chosenRunId: null,
  jobSourceKind: "pasted-text",
  suggestedName: null,
  exportCount: 0,
  nextStage: "start-review",
  modelProfiles: null,
  language: null,
};

describe("application folders over HTTP", () => {
  it("lists, creates, renames and deletes folders, and moves an application", async () => {
    const { client, call, calls } = hostOver({
      "GET /v1/workspaces/{workspaceId}/application-folders": () => ({ folders: [folder] }),
      "POST /v1/workspaces/{workspaceId}/application-folders": () => folder,
      "PATCH /v1/workspaces/{workspaceId}/application-folders/{folderId}": () => ({
        ...folder,
        name: "Banks",
      }),
      "DELETE /v1/workspaces/{workspaceId}/application-folders/{folderId}": () => ({
        folderId: folder.id,
        movedApplications: 1,
      }),
      "PATCH /v1/workspaces/{workspaceId}/applications/{applicationId}": () => moved,
    });
    const folders = createApplicationFolders(client, call);
    expect(await folders.listFolders(workspaceId)).toEqual([folder]);
    expect(await folders.createFolder(workspaceId, "Fintech")).toEqual(folder);
    expect((await folders.renameFolder(workspaceId, folder.id, "Banks")).name).toBe("Banks");
    expect(await folders.deleteFolder(workspaceId, folder.id)).toEqual({
      workspaceId,
      folderId: folder.id,
      movedApplications: 1,
    });
    const application = await folders.moveApplication(workspaceId, "app-ledger", folder.id);
    expect(application.folderId).toBe(folder.id);
    expect(calls.map(({ input }) => input)).toEqual([
      { path: { workspaceId } },
      { path: { workspaceId }, body: { name: "Fintech" } },
      { path: { workspaceId, folderId: folder.id }, body: { name: "Banks" } },
      { path: { workspaceId, folderId: folder.id } },
      { path: { workspaceId, applicationId: "app-ledger" }, body: { folderId: folder.id } },
    ]);
  });
});
