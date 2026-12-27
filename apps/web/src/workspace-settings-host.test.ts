import { ApiRequestError, type ApiSchemas } from "@draft-loop/client-core/api-client";
import type { ReviewScreenState } from "@draft-loop/ui/model";
import { describe, expect, it, vi } from "vitest";

import { hostOver } from "./host-test-support.js";
import { createWorkspaceSettings } from "./workspace-settings-host.js";

const workspaceId = "owner";
const catalog: ApiSchemas["ModelCatalog"] = {
  models: [
    {
      id: "economy-anthropic-author",
      version: 1,
      company: "anthropic",
      model: "claude-sonnet-5-5",
      tier: "economy",
      roles: ["author"],
      qualityStatus: "unvalidated",
      testingOnly: false,
      defaultEffort: "low",
      effortLevels: ["low", "medium", "high", "xhigh", "max"],
      pricing: {
        inputUsdPerMillion: 2,
        outputUsdPerMillion: 10,
        cacheReadUsdPerMillion: 0.2,
        cacheWriteUsdPerMillion: 4,
        maxInputTokens: 1_000_000,
      },
    },
    {
      id: "standard-openai-critic",
      version: 2,
      company: "openai",
      model: "gpt-6.1-sol",
      tier: "standard",
      roles: ["critic"],
      qualityStatus: "unvalidated",
      testingOnly: false,
      defaultEffort: "low",
      effortLevels: ["low", "medium", "high", "xhigh", "max"],
      pricing: {
        inputUsdPerMillion: 2,
        outputUsdPerMillion: 10,
        cacheReadUsdPerMillion: 0.1,
        cacheWriteUsdPerMillion: 2.5,
        maxInputTokens: 272_000,
      },
    },
  ],
  presets: [
    {
      id: "balanced",
      label: "Balanced",
      tier: "standard",
      author: { id: "economy-anthropic-author", version: 6 },
      critic: { id: "balanced-openai-critic", version: 1 },
    },
  ],
  defaultPresetId: "balanced",
  localModels: ["qwen3:32b"],
};

function settingsOver(handlers: Parameters<typeof hostOver>[0]) {
  const { client, call, calls } = hostOver(handlers);
  const reloaded = { workspaceId, runId: "pending" } as ReviewScreenState;
  const loadReview = vi.fn(async () => reloaded);
  return { port: createWorkspaceSettings(client, call, loadReview), calls, reloaded, loadReview };
}

describe("the workspace's models", () => {
  it("lists a company's models and the profiles the service runs, from its catalog", async () => {
    const { port, calls } = settingsOver({ "GET /v1/model-catalog": () => catalog });

    expect(await port.listModels("anthropic")).toMatchObject({
      provider: "anthropic",
      models: [{ id: "claude-sonnet-5-5" }],
    });
    expect(await port.listModels("local")).toMatchObject({ models: [{ id: "qwen3:32b" }] });
    await expect(port.listModels("mistral")).rejects.toThrow("Anthropic, OpenAI");
    expect(await port.getModelProfileSupport(workspaceId)).toEqual({
      workspaceId,
      authModes: { anthropic: "api-key", openai: "api-key" },
      profiles: [
        { id: "economy-anthropic-author", version: 1, supported: true },
        { id: "standard-openai-critic", version: 2, supported: true },
      ],
      presetIds: ["balanced"],
    });
    expect(
      await port.previewIndependence(
        { company: "anthropic", modelId: "claude-sonnet-5-5" },
        { company: "openai", modelId: "gpt-6.1-sol" },
      ),
    ).toMatchObject({ lineagesDistinct: true });
    expect(calls).toHaveLength(3);
  });

  it("changes them and reloads the review, refusing what the gateway cannot route", async () => {
    const { port, calls, reloaded, loadReview } = settingsOver({
      "PATCH /v1/workspaces/{workspaceId}/models": () => ({}),
    });
    const selection = {
      authorCompany: "openai",
      authorModel: "gpt-6.1-sol",
      criticCompany: "anthropic",
      criticModel: "claude-sonnet-5-5",
    } as const;

    expect(await port.configureModels(workspaceId, selection)).toBe(reloaded);
    await expect(
      port.configureModels(workspaceId, {
        ...selection,
        authorCompany: "local",
        localEndpoint: "http://127.0.0.1:11434",
      }),
    ).rejects.toMatchObject({ code: "operation-failed" });
    expect(loadReview).toHaveBeenCalledOnce();
    // A local model with no address of its own runs on the service's endpoint.
    await port.configureModels(workspaceId, {
      ...selection,
      authorCompany: "local",
      authorModel: "qwen3:32b",
    });

    const critic = { company: "anthropic", model: "claude-sonnet-5-5" };
    expect(calls.map(({ input }) => input)).toEqual([
      {
        path: { workspaceId },
        body: { author: { company: "openai", model: "gpt-6.1-sol" }, critic },
      },
      { path: { workspaceId }, body: { author: { company: "local", model: "qwen3:32b" }, critic } },
    ]);
  });
});

describe("the writing policy", () => {
  const saved = {
    checksum: "c".repeat(64),
    version: `sha256:${"c".repeat(12)}`,
    createdAt: "2026-10-23T08:00:00.000Z",
    priorChecksum: null,
    content: "# Writing policy\n\nKeep each bullet to one sentence.",
  };
  const { content, version, checksum } = saved;
  const template = "# Default CV writing policy\n";
  const missing = () => {
    throw new ApiRequestError(404, "not_found", "No such version.");
  };

  it("reads an exact earlier version by checksum, never the template", async () => {
    const { port, calls } = settingsOver({
      "GET /v1/workspaces/{workspaceId}/writing-policy/versions/{checksum}": ({ path }) =>
        (path as { checksum: string }).checksum === checksum ? saved : missing(),
    });

    expect(await port.readWritingPolicy(workspaceId, checksum)).toEqual({
      workspaceId,
      content,
      version,
      checksum,
      isDefaultTemplate: false,
    });
    await expect(port.readWritingPolicy(workspaceId, "f".repeat(64))).rejects.toMatchObject({
      code: "not-found",
    });
    expect(calls).toHaveLength(2);
  });

  it("opens on the template until one is saved, and reloads the review after a save", async () => {
    let stored: typeof saved | undefined;
    const { port, reloaded } = settingsOver({
      "GET /v1/workspaces/{workspaceId}/writing-policy": () => stored ?? missing(),
      "GET /v1/writing-policy-template": () => ({ content: template }),
      "PUT /v1/workspaces/{workspaceId}/writing-policy": ({ body }) => {
        stored = { ...saved, ...(body as { content: string }) };
        return stored;
      },
    });

    expect(await port.readWritingPolicy(workspaceId)).toEqual({
      workspaceId,
      content: template,
      version: null,
      checksum: null,
      isDefaultTemplate: true,
    });
    expect(await port.saveWritingPolicy(workspaceId, content)).toBe(reloaded);
    expect(await port.readWritingPolicy(workspaceId)).toMatchObject({
      content,
      checksum,
      isDefaultTemplate: false,
    });
  });
});
