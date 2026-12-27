import { describe, expect, it } from "vitest";

import { createFactUsage } from "./fact-usage-host.js";
import { hostOver } from "./host-test-support.js";

const workspaceId = "owner";
const key = "fu1-achievement-0123456789abcdef";

describe("fact usage over HTTP", () => {
  it("reads and sets usage levels by key, never by fact text", async () => {
    const { client, call, calls } = hostOver({
      "GET /v1/workspaces/{workspaceId}/fact-usage": () => ({ usage: { sections: {}, facts: {} } }),
      "PUT /v1/workspaces/{workspaceId}/fact-usage": () => ({
        usage: { sections: {}, facts: { [key]: "never-say" } },
      }),
    });
    const usage = createFactUsage(client, call);
    expect(await usage.getFactUsage(workspaceId)).toEqual({ sections: {}, facts: {} });
    expect(
      await usage.setFactUsage(workspaceId, { kind: "fact", key, level: "never-say" }),
    ).toEqual({ sections: {}, facts: { [key]: "never-say" } });
    expect(calls[1]?.input).toEqual({
      path: { workspaceId },
      body: { kind: "fact", key, level: "never-say" },
    });
  });
});
