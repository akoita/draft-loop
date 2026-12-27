import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  describeApplicationsConformance,
  describeCandidateKnowledgeRetrievalConformance,
  describeCandidateKnowledgeVectorConformance,
  describeHistoryRecordsConformance,
  describeWorkspaceSettingsConformance,
} from "@draft-loop/storage/conformance";
import { describe, expect, it } from "vitest";

import { openEmbeddedTenancy } from "./embedded.js";

const at = "2026-12-27T10:00:00.000Z";
const workspace = {
  id: "workspace-1",
  state: "collecting",
  createdAt: at,
  updatedAt: at,
} as const;

async function openStorage() {
  const tenancy = await openEmbeddedTenancy();
  return { storage: tenancy.forTenant("tenant-a"), close: tenancy.close };
}

describe("embedded Postgres storage", () => {
  describeHistoryRecordsConformance("embedded Postgres", openStorage);
  describeApplicationsConformance("embedded Postgres", openStorage);
  describeCandidateKnowledgeRetrievalConformance("embedded Postgres", openStorage);
  describeCandidateKnowledgeVectorConformance("embedded Postgres", openStorage);
  describeWorkspaceSettingsConformance("embedded Postgres", async () => {
    const { storage, close } = await openStorage();
    return {
      storage: {
        settings: storage.workspaceSettings,
        workspaces: ["workspaces/first", "workspaces/second"],
      },
      close,
    };
  });

  it("keeps each tenant's rows, and each store, apart", async () => {
    const first = await openEmbeddedTenancy();
    const second = await openEmbeddedTenancy();
    try {
      await first.forTenant("tenant-a").saveWorkspace(workspace);
      expect(await first.forTenant("tenant-a").getWorkspace("workspace-1")).toMatchObject({
        id: "workspace-1",
      });
      expect(await first.forTenant("tenant-b").getWorkspace("workspace-1")).toBeUndefined();
      expect(await second.forTenant("tenant-a").getWorkspace("workspace-1")).toBeUndefined();
    } finally {
      await first.close();
      await second.close();
    }
  });

  it("reopens the data a folder keeps", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "draft-loop-embedded-"));
    try {
      const written = await openEmbeddedTenancy({ dataDir });
      await written.forTenant("tenant-a").saveWorkspace(workspace);
      await written.close();
      const reopened = await openEmbeddedTenancy({ dataDir });
      expect(await reopened.forTenant("tenant-a").getWorkspace("workspace-1")).toMatchObject({
        id: "workspace-1",
      });
      await reopened.close();
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});
