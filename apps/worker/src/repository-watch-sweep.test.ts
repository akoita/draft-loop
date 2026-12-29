import { GithubReadError } from "@draft-loop/ingestion/github-repository";
import type { WorkspaceSettingsPort } from "@draft-loop/storage";
import { describe, expect, it } from "vitest";

import { type RepositoryWatchPorts, sweepRepositoryWatch } from "./repository-watch-sweep.js";

const now = new Date("2026-05-20T10:00:00Z");
const list = JSON.stringify({
  schemaVersion: 1,
  enabled: true,
  logins: [],
  repositories: [
    {
      name: "ada-example/tidemark",
      origin: "evidence",
      yours: true,
      enabled: true,
      readCommit: "c1",
      readAt: "2026-05-01T10:00:00Z",
    },
  ],
});

function world(head: () => Promise<{ commit: string; pushedAt: string }>) {
  const docs = new Map<string, string>();
  const queued: string[] = [];
  const errors: unknown[] = [];
  const settings = {
    read: async (root: string) => docs.get(root) ?? list,
    write: async (root: string, _name: string, content: string) => void docs.set(root, content),
  } as unknown as WorkspaceSettingsPort;
  const ports: RepositoryWatchPorts = {
    ownerTenantId: "owner",
    organisationsActiveSince: async (since) => {
      expect(since.toISOString()).toBe("2026-04-20T10:00:00.000Z");
      return ["org-a", "org-b"];
    },
    workspacesDue: async (tenantId, day) => {
      expect(day).toBe("2026-05-20");
      return tenantId === "org-b" ? ["one", "erased"] : ["one"];
    },
    settingsFor: () => settings,
    workspaceRoot: ({ tenantId, workspaceId }) => `${tenantId}/${workspaceId}`,
    recordErased: async ({ workspaceId }) => workspaceId === "erased",
    reader: { head },
    queueReads: async ({ tenantId, workspaceId }) => void queued.push(`${tenantId}/${workspaceId}`),
    onError: (_job, error) => errors.push(error),
  };
  return { ports, queued, errors, docs };
}

describe("the daily check for new work (#4213)", () => {
  it("queues one job per workspace with a due read, the owner's included", async () => {
    const { ports, queued, docs } = world(async () => ({ commit: "c2", pushedAt: "" }));
    expect(await sweepRepositoryWatch(ports, now)).toEqual({ workspaces: 3, stopped: false });
    expect(queued).toEqual(["owner/one", "org-a/one", "org-b/one"]);
    expect(docs.has("org-b/erased")).toBe(false);
  });

  it("asks GitHub nothing for organisations the feature does not reach", async () => {
    const { ports, queued, docs } = world(async () => ({ commit: "c2", pushedAt: "" }));
    const reaches = (tenantId: string) => tenantId === "org-a";
    expect((await sweepRepositoryWatch({ ...ports, reaches }, now)).workspaces).toBe(1);
    expect(queued).toEqual(["org-a/one"]);
    expect([...docs.keys()]).toEqual(["org-a/one"]);
  });

  it("queues nothing without a new commit", async () => {
    const { ports, queued } = world(async () => ({ commit: "c1", pushedAt: "" }));
    expect((await sweepRepositoryWatch(ports, now)).workspaces).toBe(3);
    expect(queued).toEqual([]);
  });

  it("stops at GitHub's limit and goes on past another failure", async () => {
    let calls = 0;
    const limited = world(async () => {
      calls += 1;
      throw new GithubReadError("rate-limited");
    });
    expect(await sweepRepositoryWatch(limited.ports, now)).toEqual({
      workspaces: 0,
      stopped: true,
    });
    expect(calls).toBe(1);
    expect(limited.docs.size).toBe(0);
    const broken = world(async () => {
      throw new Error("broken");
    });
    expect((await sweepRepositoryWatch(broken.ports, now)).stopped).toBe(false);
    expect(broken.errors).toHaveLength(3);
  });
});
