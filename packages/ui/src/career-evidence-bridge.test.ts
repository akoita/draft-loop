import { describe, expect, it } from "vitest";
import {
  type BridgeCommand,
  bridgeCapabilities,
  createCapabilityPort,
  type NativeBridge,
} from "./bridge.js";
import { createBridgeReviewPort } from "./native.js";

const commands = ["knowledge.ensure-default"] as const;

function bridge(invoke: NativeBridge["invoke"]): NativeBridge {
  return { capabilities: bridgeCapabilities, invoke };
}

async function _respond(command: BridgeCommand, value: unknown) {
  return createCapabilityPort(bridge(async () => ({ ok: true, value }))).execute(command);
}

const ensured = {
  storeId: "store-1",
  knowledgeBaseId: "base-1",
  displayName: "Career evidence",
  created: true,
};

describe("career evidence bridge commands", () => {
  it("advertises every command as a capability", () => {
    expect(bridgeCapabilities).toEqual(expect.arrayContaining([...commands]));
  });

  it("exposes the commands to the renderer only when the host advertises them", async () => {
    const calls: BridgeCommand[] = [];
    const port = createBridgeReviewPort(
      createCapabilityPort(
        bridge(async (command) => {
          calls.push(command);
          return { ok: true, value: ensured };
        }),
      ),
    );
    await expect(port.ensureDefaultCandidateKnowledgeBase?.("workspace-1")).resolves.toEqual(
      ensured,
    );
    await port.ensureDefaultCandidateKnowledgeBase?.("workspace-1", "Notes");
    expect(calls).toEqual([
      { type: "knowledge.ensure-default", input: { workspaceId: "workspace-1" } },
      {
        type: "knowledge.ensure-default",
        input: { workspaceId: "workspace-1", displayName: "Notes" },
      },
    ]);
    const without = createBridgeReviewPort(
      createCapabilityPort({
        capabilities: bridgeCapabilities.filter((name) => !commands.some((c) => c === name)),
        invoke: async () => ({ ok: true, value: ensured }),
      }),
    );
    expect(without.ensureDefaultCandidateKnowledgeBase).toBeUndefined();
  });
});
