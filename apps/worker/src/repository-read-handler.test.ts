import type { RepositoryReadDependencies } from "@draft-loop/application/repository-fact-reading";
import { describe, expect, it, vi } from "vitest";
import {
  createRepositoryReadHandler,
  type HostedRepositoryReadsOptions,
  hostedRepositoryReads,
} from "./repository-read-handler.js";

const job = { tenantId: "tenant-1", workspaceId: "workspace-1" };
const setting = JSON.stringify({
  schemaVersion: 1,
  enabled: true,
  logins: ["ada-example"],
  repositories: [
    {
      name: "ada-example/tidemark",
      origin: "evidence",
      yours: true,
      enabled: true,
      requestedAt: "2026-05-02T00:00:00Z",
    },
  ],
});

function dependencies() {
  let text = setting;
  return {
    settings: {
      read: vi.fn(async () => text),
      write: async (_root: string, _name: string, content: string) => {
        text = content;
      },
      remove: async () => true,
    },
    refusal: async () => "paused",
    failedCostUsd: () => 0,
  } as unknown as RepositoryReadDependencies;
}

describe("repository read jobs (#4201)", () => {
  it("makes the reads asked for and reports outcomes without a repository name", async () => {
    const onRead = vi.fn();
    const handle = createRepositoryReadHandler({
      dependenciesFor: dependencies,
      workspaceRoot: () => "/w",
      onRead,
    });
    await handle(job);
    expect(onRead.mock.calls).toEqual([[job, { outcome: "paused", added: 0, costUsd: 0 }]]);
  });

  it("does nothing for an erased record", async () => {
    const ports = dependencies();
    await createRepositoryReadHandler({
      dependenciesFor: () => ports,
      workspaceRoot: () => "/w",
      recordErased: async () => true,
    })(job);
    expect(ports.settings.read).not.toHaveBeenCalled();
  });

  it("does nothing for an organisation the feature does not reach", async () => {
    const ports = dependencies();
    const onRead = vi.fn();
    const handle = createRepositoryReadHandler({
      dependenciesFor: () => ports,
      workspaceRoot: () => "/w",
      reaches: (tenantId) => tenantId === "tenant-2",
      onRead,
    });
    await handle(job);
    expect(ports.settings.read).not.toHaveBeenCalled();
    await handle({ ...job, tenantId: "tenant-2" });
    expect(onRead).toHaveBeenCalledOnce();
  });

  it("calls no model without provider data, while paused or without consent", async () => {
    const refusal = (extra: Partial<HostedRepositoryReadsOptions>) =>
      hostedRepositoryReads({
        tenancy: { forTenant: () => ({}) } as never,
        blobsFor: () => ({}) as never,
        serviceFor: () => ({}) as never,
        workspaceRoot: () => "/w",
        reader: {} as never,
        allowProviderData: true,
        requireScreening: false,
        modelCallsPaused: async () => false,
        ...extra,
      })(job).refusal?.();
    expect(await refusal({})).toBeUndefined();
    expect(await refusal({ allowProviderData: false })).toBe("paused");
    expect(await refusal({ modelCallsPaused: async () => true })).toBe("paused");
    expect(await refusal({ consentFor: async () => false })).toBe("consent-required");
    expect(await refusal({ consentFor: async () => true })).toBeUndefined();
  });
});
