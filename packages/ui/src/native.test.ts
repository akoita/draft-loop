import { describe, expect, it, vi } from "vitest";
import type { NativeBridge } from "./bridge.js";
import { createFixtureReviewState } from "./model.js";
import { projectModelProfileSupport } from "./model-profile-bridge.js";
import { createBridgeReviewPort, createNativeCapabilityPort } from "./native.js";

function _canonicalCandidateProfileResult(
  workspaceId: string,
  version = 1,
  status: "draft" | "reviewed" = "draft",
): Record<string, unknown> {
  const capturedAt = "2026-08-28T10:00:00.000Z";
  return {
    workspaceId,
    profileId: "profile-1",
    version,
    parentVersion: version === 1 ? null : version - 1,
    status,
    createdAt: capturedAt,
    updatedAt: capturedAt,
    reviewedAt: status === "reviewed" ? capturedAt : null,
    checksum: "b".repeat(64),
    facts: [
      {
        id: "fact-link",
        category: "approved-link",
        field: "url",
        value: "https://approved.example.test/me",
        provenance: [
          {
            storeId: "store-1",
            knowledgeBaseId: "knowledge-1",
            sourceId: "source-1",
            versionId: "version-1",
            kind: "candidate-provided",
          },
        ],
      },
    ],
    issues: [],
  };
}

describe("the host port", () => {
  it("allows a job page address on every host, which all fetch an approved page", () => {
    const state = createFixtureReviewState();
    const portWith = (capabilities: readonly string[]) =>
      createBridgeReviewPort(
        createNativeCapabilityPort({
          capabilities: capabilities as never,
          invoke: async () => ({ ok: true, value: state }),
        }),
      );

    expect(portWith(["review.load", "source.add-url"]).jobPagesAllowed).toBeUndefined();
    expect(portWith(["review.load"]).jobPagesAllowed).toBeUndefined();
  });
});

describe("desktop workspace model settings capability", () => {
  it("configures the exact full pair and reloads the refreshed preflight", async () => {
    const state = createFixtureReviewState();
    const refreshed = {
      ...state,
      providerTransmissionPreflight: {
        ...state.providerTransmissionPreflight,
        acknowledged: false,
        acknowledgedAt: null,
        fingerprint: "c".repeat(64),
      },
    };
    const invoke = vi.fn<NativeBridge["invoke"]>(async (command) => {
      if (command.type === "review.load") return { ok: true, value: refreshed };
      if (command.type === "workspace.configure-models") {
        return {
          ok: true,
          value: {
            workspaceId: state.workspaceId,
            authorCompany: "anthropic",
            authorModel: "claude-sonnet-4-5",
            criticCompany: "openai",
            criticModel: "gpt-5.6-luna",
            localEndpoint: null,
          },
        };
      }
      throw new Error("Unexpected command in native model-settings test.");
    });
    const port = createBridgeReviewPort(
      createNativeCapabilityPort({
        capabilities: ["workspace.configure-models", "review.load"],
        invoke,
      }),
    );

    await expect(
      port.configureModels?.(state.workspaceId, {
        authorCompany: "anthropic",
        authorModel: "claude-sonnet-4-5",
        criticCompany: "openai",
        criticModel: "gpt-5.6-luna",
      }),
    ).resolves.toMatchObject({
      workspaceId: state.workspaceId,
      providerTransmissionPreflight: { acknowledged: false, fingerprint: "c".repeat(64) },
    });
    expect(invoke.mock.calls.map(([command]) => command)).toEqual([
      {
        type: "workspace.configure-models",
        input: {
          workspaceId: state.workspaceId,
          authorCompany: "anthropic",
          authorModel: "claude-sonnet-4-5",
          criticCompany: "openai",
          criticModel: "gpt-5.6-luna",
        },
      },
      { type: "review.load", input: {} },
    ]);
  });

  it("omits configuration when the host lacks its capability", () => {
    const port = createBridgeReviewPort(
      createNativeCapabilityPort({
        capabilities: ["review.load"],
        invoke: vi.fn<NativeBridge["invoke"]>(),
      }),
    );

    expect(port.configureModels).toBeUndefined();
  });
});

describe("desktop model profile support capability", () => {
  it("binds route support to the requested workspace without credentials or discovery calls", async () => {
    const support = projectModelProfileSupport("workspace-1", {
      anthropic: "api-key",
      openai: "user-session",
    });
    const invoke = vi.fn<NativeBridge["invoke"]>(async () => ({ ok: true, value: support }));
    const port = createBridgeReviewPort(
      createNativeCapabilityPort({ capabilities: ["models.profile-support"], invoke }),
    );

    await expect(port.getModelProfileSupport?.("workspace-1")).resolves.toEqual(support);
    expect(invoke).toHaveBeenCalledWith({
      type: "models.profile-support",
      input: { workspaceId: "workspace-1" },
    });
  });

  it("does not expose profile route support when the host lacks its capability", () => {
    const port = createBridgeReviewPort(
      createNativeCapabilityPort({
        capabilities: ["review.load"],
        invoke: vi.fn<NativeBridge["invoke"]>(),
      }),
    );

    expect(port.getModelProfileSupport).toBeUndefined();
  });
});
