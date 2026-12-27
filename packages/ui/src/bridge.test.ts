import { describe, expect, it, vi } from "vitest";
import { bridgeCapabilities, createCapabilityPort, type NativeBridge } from "./bridge.js";
import { createFixtureReviewState, reduceReviewState } from "./model.js";
import { createBridgeReviewPort } from "./native.js";

function bridge(
  invoke: NativeBridge["invoke"],
  capabilities: NativeBridge["capabilities"] = bridgeCapabilities,
): NativeBridge {
  return { capabilities, invoke };
}

function _canonicalCandidateProfileResult(
  version = 1,
  status: "draft" | "reviewed" = "draft",
): Record<string, unknown> {
  const capturedAt = "2026-08-28T10:00:00.000Z";
  return {
    workspaceId: "workspace-1",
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

describe("the capability port", () => {
  it("passes a command and its value through, and refuses one the host does not offer", async () => {
    const value = { provider: "local", models: [], truncated: false };
    const invoke = vi.fn(async () => ({ ok: true, value }) as const);
    const port = createCapabilityPort({ capabilities: ["models.list"], invoke });
    const command = { type: "models.list", input: { provider: "local" } } as const;

    expect(await port.execute(command)).toEqual({ ok: true, value });
    expect(invoke).toHaveBeenCalledExactlyOnceWith(command);
    expect(
      await port.execute({ type: "run.stop", input: { workspaceId: "w", runId: "r" } }),
    ).toMatchObject({ ok: false, error: { code: "capability-unavailable" } });
    expect(invoke).toHaveBeenCalledOnce();
  });

  it("keeps a host's refusal, and hides what an unexpected failure said", async () => {
    const refusal = { code: "not-found", message: "This run was not found." } as const;
    const answer = (invoke: NativeBridge["invoke"]) =>
      createCapabilityPort({ capabilities: ["run.stop"], invoke }).execute({
        type: "run.stop",
        input: { workspaceId: "w", runId: "r" },
      });

    expect(await answer(async () => ({ ok: false, error: refusal }))).toEqual({
      ok: false,
      error: { ...refusal, capability: "run.stop" },
    });
    expect(await answer(() => Promise.reject(new Error("private /home/path")))).toEqual({
      ok: false,
      error: {
        code: "operation-failed",
        message: "The desktop operation could not be completed.",
        capability: "run.stop",
      },
    });
  });

  it("adapts host-backed review load and dispatch into the desktop review port", async () => {
    const state = createFixtureReviewState();
    const invoke = vi.fn<NativeBridge["invoke"]>(async (command) => ({
      ok: true,
      value: command.type === "review.load" ? state : { ...state, state: "approved" },
    }));
    const port = createBridgeReviewPort(
      createCapabilityPort(bridge(invoke, ["review.load", "review.dispatch"])),
    );

    await expect(port.load()).resolves.toEqual(state);
    await expect(port.dispatch(state, { type: "approve" })).resolves.toMatchObject({
      state: "approved",
    });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("adapts opportunity capabilities with the active workspace identity", async () => {
    const state = createFixtureReviewState();
    const record = {
      workspaceId: state.workspaceId,
      briefId: "brief-1",
      version: 1,
      priorVersion: null,
      status: "draft",
      createdAt: "2026-08-28T10:00:00.000Z",
      reviewedAt: null,
      checksum: null,
      sources: [
        {
          id: "candidate-guidance",
          kind: "candidate-input",
          classification: "candidate-instruction",
          status: "available",
          checksum: "a".repeat(64),
          capturedAt: "2026-08-28T10:00:00.000Z",
        },
      ],
      role: null,
      employer: null,
      responsibilities: [],
      requirements: [],
      priorities: [],
      candidateInstructions: {
        tone: null,
        applicationGoal: null,
        forbiddenLanguage: [],
        focusAreas: [],
      },
      issues: [],
    };
    const invoke = vi.fn<NativeBridge["invoke"]>(async (command) => {
      if (command.type === "review.load") return { ok: true, value: state };
      if (command.type === "opportunity.list") {
        return {
          ok: true,
          value: { workspaceId: state.workspaceId, briefId: "brief-1", versions: [record] },
        };
      }
      return { ok: true, value: record };
    });
    const port = createBridgeReviewPort(
      createCapabilityPort(
        bridge(invoke, [
          "review.load",
          "opportunity.create",
          "opportunity.get",
          "opportunity.list",
          "opportunity.edit",
          "opportunity.review",
        ]),
      ),
    );

    await expect(
      port.createOpportunity?.({
        sources: [
          {
            id: "candidate-guidance",
            kind: "candidate-input",
            classification: "candidate-instruction",
            content: "Use a direct tone.",
          },
        ],
        providerTransmissionApproved: false,
      }),
    ).resolves.toEqual(record);
    await expect(port.getOpportunity?.("brief-1")).resolves.toEqual(record);
    await expect(port.listOpportunityVersions?.("brief-1")).resolves.toMatchObject({
      versions: [record],
    });
    await expect(
      port.editOpportunity?.({ briefId: "brief-1", expectedVersion: 1, patch: {} }),
    ).resolves.toEqual(record);
    await expect(port.reviewOpportunity?.("brief-1", 1)).resolves.toEqual(record);

    const operationCalls = invoke.mock.calls
      .map(([command]) => command)
      .filter((command) => command.type.startsWith("opportunity."));
    expect(operationCalls).toEqual([
      {
        type: "opportunity.create",
        input: {
          workspaceId: state.workspaceId,
          sources: [
            {
              id: "candidate-guidance",
              kind: "candidate-input",
              classification: "candidate-instruction",
              content: "Use a direct tone.",
            },
          ],
          providerTransmissionApproved: false,
        },
      },
      {
        type: "opportunity.get",
        input: { workspaceId: state.workspaceId, briefId: "brief-1" },
      },
      {
        type: "opportunity.list",
        input: { workspaceId: state.workspaceId, briefId: "brief-1" },
      },
      {
        type: "opportunity.edit",
        input: {
          workspaceId: state.workspaceId,
          briefId: "brief-1",
          expectedVersion: 1,
          patch: {},
        },
      },
      {
        type: "opportunity.review",
        input: { workspaceId: state.workspaceId, briefId: "brief-1", expectedVersion: 1 },
      },
    ]);
  });

  it("carries the recorded independence claim, rationale included, back to the renderer", async () => {
    // The result normalizers keep hand-written allowlists. A field that the
    // host reports and the allowlist has never heard of would not reach the
    // trust panel, which is why this asserts the whole record survives.
    const fixture = createFixtureReviewState();
    const rationale = "One lineage on both sides.\nA deliberate self-review experiment.";
    const state = {
      ...fixture,
      providerExposure: {
        ...fixture.providerExposure,
        independentReview: {
          authorLineage: "gpt-oss-20b",
          criticLineage: "gpt-oss-20b",
          lineagesDistinct: false,
          required: true,
          overrideRationale: rationale,
        },
      },
    };
    const port = createCapabilityPort(
      bridge(async () => ({ ok: true, value: state }), ["review.load"]),
    );

    await expect(
      port.execute({ type: "review.load", input: { workspaceId: state.workspaceId } }),
    ).resolves.toEqual({ ok: true, value: state });

    const withoutOverride = createCapabilityPort(
      bridge(async () => ({ ok: true, value: fixture }), ["review.load"]),
    );

    await expect(
      withoutOverride.execute({ type: "review.load", input: { workspaceId: fixture.workspaceId } }),
    ).resolves.toMatchObject({
      ok: true,
      value: {
        providerExposure: {
          independentReview: { lineagesDistinct: true, overrideRationale: null },
        },
      },
    });
  });

  it("clears provider failure details after local recovery or stop reduction", () => {
    const state = {
      ...createFixtureReviewState(),
      state: "provider-error" as const,
      providerFailure: {
        code: "timeout" as const,
        explanation: "The provider request timed out.",
        provider: "openai",
        model: "gpt-5",
        step: "critic" as const,
        role: "critic" as const,
        attempt: 1,
        maxAttempts: 3,
        retryAvailable: true,
        automaticRetry: false,
        retryNotBefore: null,
        availableActions: ["retry", "return-to-review", "stop"] as const,
        diagnostics: [],
      },
    };

    expect(reduceReviewState(state, { type: "recover-to-review" }).providerFailure).toBeNull();
    expect(reduceReviewState(state, { type: "stop" }).providerFailure).toBeNull();
  });

  it("validates bounded candidate-knowledge readiness summaries", async () => {
    const port = createCapabilityPort(
      bridge(
        async () => ({
          ok: true,
          value: {
            storeId: "store-1",
            knowledgeBaseId: "kb-1",
            state: "active",
            sourceCount: 2,
            readyCount: 1,
            blockedCount: 1,
            blockerReasons: ["refresh-changed"],
          },
        }),
        ["knowledge.readiness"],
      ),
    );
    await expect(
      port.execute({
        type: "knowledge.readiness",
        input: { storeId: "store-1", knowledgeBaseId: "kb-1" },
      }),
    ).resolves.toMatchObject({
      ok: true,
      value: { sourceCount: 2, readyCount: 1, blockedCount: 1 },
    });
  });
});
