import { describe, expect, it } from "vitest";

import { createActivityFeed } from "./activity-feed-host.js";
import { hostOver } from "./host-test-support.js";

describe("the activity feed over HTTP", () => {
  it("reads what happened after the cursor, naming the agent that did it", async () => {
    const event = {
      sequence: 7,
      kind: "run.started",
      run_id: "run-1",
      application_id: null,
      created_at: "2026-12-01T10:00:00.000Z",
    };
    const { client, call, calls } = hostOver({
      "GET /v1/workspaces/{workspaceId}/activity": () => ({
        cursor: 8,
        events: [
          { ...event, actor: { kind: "agent", client_id: "codex" } },
          { ...event, sequence: 8, actor: { kind: "user", client_id: null } },
        ],
      }),
    });
    const feed = createActivityFeed(client, call);
    expect((await feed.read("owner", 6)).events).toEqual([
      {
        sequence: 7,
        kind: "run.started",
        actor: { kind: "agent", clientId: "codex" },
        runId: "run-1",
        applicationId: null,
        createdAt: event.created_at,
      },
      expect.objectContaining({ sequence: 8, actor: { kind: "user" } }),
    ]);
    await feed.read("owner", null);
    expect(calls.map(({ input }) => input)).toEqual([
      { path: { workspaceId: "owner" }, query: { after: 6 } },
      { path: { workspaceId: "owner" } },
    ]);
  });
});
