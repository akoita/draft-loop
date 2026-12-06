import { describe, expect, it } from "vitest";

import {
  createMemoryWorkspaceActivityStore,
  workspaceActivityRetentionMs,
} from "./workspace-activity.js";
import { expectWorkspaceActivityStore } from "./workspace-activity-conformance.js";

describe("in-memory workspace activity", () => {
  it("meets the store's conformance suite", async () => {
    await expectWorkspaceActivityStore(createMemoryWorkspaceActivityStore());
  });

  it("drops events older than the retention as new ones arrive", async () => {
    let at = Date.parse("2026-12-01T00:00:00.000Z");
    const store = createMemoryWorkspaceActivityStore({ now: () => at });
    const event = {
      workspaceId: "owner",
      kind: "run_started" as const,
      actor: { kind: "service" as const },
      runId: "run-1",
      applicationId: null,
    };
    await store.append(event);
    at += workspaceActivityRetentionMs + 1;
    await store.append({ ...event, runId: "run-2" });
    const page = await store.listAfter("owner", 0, 100);
    expect(page.events.map((held) => held.runId)).toEqual(["run-2"]);
  });
});
