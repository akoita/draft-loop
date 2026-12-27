import { describe, expect, it } from "vitest";
import { bridgeCapabilities, createCapabilityPort, type NativeBridge } from "./bridge.js";
import { createFixtureReviewState } from "./model.js";
import { createBridgeReviewPort } from "./native.js";

const latest = {
  workspaceId: "workspace-1",
  briefId: "target-role",
  version: 2,
  status: "draft",
  requirementCount: 5,
  criticalCount: 2,
};

function bridge(
  invoke: NativeBridge["invoke"],
  capabilities: NativeBridge["capabilities"] = bridgeCapabilities,
): NativeBridge {
  return { capabilities, invoke };
}

describe("opportunity.latest bridge command", () => {
  it("reaches the renderer port as getLatestOpportunity only when the capability exists", async () => {
    const state = { ...createFixtureReviewState(), workspaceId: "workspace-1" };
    const invoke = async (command: { type: string }) =>
      command.type === "review.load"
        ? { ok: true as const, value: state }
        : { ok: true as const, value: latest };
    const withCapability = createBridgeReviewPort(
      createCapabilityPort(bridge(invoke as never, ["review.load", "opportunity.latest"])),
    );
    await expect(withCapability.getLatestOpportunity?.()).resolves.toEqual(latest);
    const without = createBridgeReviewPort(
      createCapabilityPort(bridge(invoke as never, ["review.load"])),
    );
    expect(without.getLatestOpportunity).toBeUndefined();
  });
});
