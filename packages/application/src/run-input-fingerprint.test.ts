import type { ContextSnapshot } from "@draft-loop/domain";
import type { ExecutionRecord } from "@draft-loop/orchestrator";
import { runRecordInputFingerprintSchema } from "@draft-loop/schemas/run-record";
import { describe, expect, it } from "vitest";

import { fingerprint, runInputFingerprint } from "./run-input-fingerprint.js";

const profile = {
  id: "economy-anthropic-author",
  version: 3,
  provider: "anthropic",
  modelId: "claude-sonnet-5-5",
  tier: "economy",
  roles: ["author"],
  runtime: { effort: "medium", maxOutputTokens: 64000, thinking: { mode: "provider-default" } },
  knownLimits: { maxOutputTokens: 128000 },
};

function context(overrides: Record<string, unknown> = {}): ContextSnapshot {
  return {
    schemaVersion: 1,
    id: "context-1",
    workspaceId: "workspace-1",
    createdAt: "2026-12-01T00:00:00.000Z",
    jobDescription: "Private job text",
    requirements: [{ id: "r1", text: "Private requirement", priority: "high" }],
    candidateInstructions: "",
    language: "en",
    modelConfiguration: {
      author: {
        company: "anthropic",
        modelId: "claude-sonnet-5-5",
        role: "author",
        promptTemplateVersion: "cli-author-v28",
        profile,
      },
      critic: {
        company: "openai",
        modelId: "gpt-6.1-terra",
        role: "critic",
        promptTemplateVersion: "cli-critic-v13",
      },
      requireProviderDiversity: true,
    },
    ...overrides,
  } as unknown as ContextSnapshot;
}

const call = {
  id: "run-1:1:author:attempt:1",
  runId: "run-1",
  contextSnapshotId: "context-1",
  round: 1,
  step: "author",
  status: "completed",
  provider: "anthropic",
  modelId: "claude-sonnet-5-5",
  providerRequestId: null,
  inputTokens: 1000,
  outputTokens: 200,
  totalTokens: 1200,
  cachedInputTokens: 900,
  estimatedUsd: 0.01,
  completedAt: "2026-12-01T00:01:00.000Z",
  attempt: 1,
  retrievedEvidence: [{ sourceId: "source-1", lineStart: 1, lineEnd: 4, rank: 1 }],
} as unknown as ExecutionRecord;

describe("run input fingerprint", () => {
  it("hashes the same content the same in any key order", () => {
    expect(fingerprint({ a: 1, b: [2, { c: 3, d: 4 }] })).toBe(
      fingerprint({ b: [2, { d: 4, c: 3 }], a: 1 }),
    );
    expect(fingerprint({ a: 1 })).not.toBe(fingerprint({ a: 2 }));
    expect(fingerprint("x")).toMatch(/^[a-f0-9]{12}$/u);
  });

  it("names each context part by a hash and leaves the run's own members out", () => {
    const result = runInputFingerprint(context(), [call]);
    expect(runRecordInputFingerprintSchema.safeParse(result).success).toBe(true);
    expect(Object.keys(result?.context ?? {})).toEqual([
      "candidateInstructions",
      "jobDescription",
      "language",
      "modelConfiguration",
      "requirements",
      "schemaVersion",
      "workspaceId",
    ]);
    expect(JSON.stringify(result)).not.toContain("Private");
  });

  it("changes only the hash of the part that changed", () => {
    const before = runInputFingerprint(context(), [])?.context ?? {};
    const after =
      runInputFingerprint(context({ id: "context-2", jobDescription: "Another job" }), [])
        ?.context ?? {};
    const changed = Object.keys(before).filter((name) => before[name] !== after[name]);
    expect(changed).toEqual(["jobDescription"]);
  });

  it("states the model settings and each call's size", () => {
    const result = runInputFingerprint(context(), [call]);
    expect(result?.models.author).toEqual({
      modelId: "claude-sonnet-5-5",
      promptTemplateVersion: "cli-author-v28",
      profileId: "economy-anthropic-author",
      profileVersion: 3,
      effort: "medium",
      thinking: "provider-default",
      maxOutputTokens: 64000,
    });
    expect(result?.models.critic).toEqual({
      modelId: "gpt-6.1-terra",
      promptTemplateVersion: "cli-critic-v13",
    });
    expect(result?.calls).toEqual([
      {
        round: 1,
        step: "author",
        status: "completed",
        attempt: 1,
        inputTokens: 1000,
        outputTokens: 200,
        cachedInputTokens: 900,
        evidenceChunks: 1,
        evidence: expect.stringMatching(/^[a-f0-9]{12}$/u),
      },
    ]);
  });

  it("has nothing to say without a recorded context", () => {
    expect(runInputFingerprint(undefined, [call])).toBeUndefined();
  });
});
