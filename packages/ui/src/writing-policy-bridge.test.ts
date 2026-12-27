import { describe, expect, it, vi } from "vitest";
import { bridgeCapabilities, createCapabilityPort, type NativeBridge } from "./bridge.js";
import { createBridgeReviewPort } from "./native.js";

const checksum = "a".repeat(64);

function bridge(
  invoke: NativeBridge["invoke"],
  capabilities: NativeBridge["capabilities"] = bridgeCapabilities,
): NativeBridge {
  return { capabilities, invoke };
}

describe("writing policy bridge commands", () => {
  it("declares both commands as capabilities", () => {
    expect(bridgeCapabilities).toEqual(
      expect.arrayContaining(["writing-policy.read", "writing-policy.save"]),
    );
  });

  it("accepts the real read result for a saved policy and for the starting template", async () => {
    const saved = {
      workspaceId: "ws-1",
      content: "Tone: warm\n",
      version: "sha256:aaaaaaaaaaaa",
      checksum,
      isDefaultTemplate: false,
    };
    const template = {
      workspaceId: "ws-1",
      content: "Tone: professional\n",
      version: null,
      checksum: null,
      isDefaultTemplate: true,
    };
    const invoke = vi.fn<NativeBridge["invoke"]>(async () => ({ ok: true, value: saved }));
    const port = createCapabilityPort(bridge(invoke));
    const read = { type: "writing-policy.read", input: { workspaceId: "ws-1" } } as const;
    await expect(port.execute(read)).resolves.toEqual({ ok: true, value: saved });
    invoke.mockResolvedValueOnce({ ok: true, value: template });
    await expect(port.execute(read)).resolves.toEqual({ ok: true, value: template });
  });

  it("exposes the renderer port methods only when the host offers the capabilities", async () => {
    const invoke = vi.fn<NativeBridge["invoke"]>();
    const withBoth = createBridgeReviewPort(createCapabilityPort(bridge(invoke)));
    expect(withBoth.readWritingPolicy).toBeTypeOf("function");
    expect(withBoth.saveWritingPolicy).toBeTypeOf("function");
    const without = createBridgeReviewPort(createCapabilityPort(bridge(invoke, ["review.load"])));
    expect(without.readWritingPolicy).toBeUndefined();
    expect(without.saveWritingPolicy).toBeUndefined();
  });

  it("sends the workspace id and the whole text when saving", async () => {
    const invoke = vi.fn<NativeBridge["invoke"]>(async (command) => {
      if (command.type === "writing-policy.save") {
        return {
          ok: true,
          value: { workspaceId: "ws-1", version: "sha256:aaaaaaaaaaaa", checksum },
        };
      }
      return { ok: false, error: { code: "operation-failed", message: "stop after save" } };
    });
    const port = createBridgeReviewPort(createCapabilityPort(bridge(invoke)));
    await expect(port.saveWritingPolicy?.("ws-1", "Tone: warm\n")).rejects.toThrow();
    expect(invoke).toHaveBeenCalledWith({
      type: "writing-policy.save",
      input: { workspaceId: "ws-1", content: "Tone: warm\n" },
    });
  });
});
