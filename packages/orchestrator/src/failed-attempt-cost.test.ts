import { createWorkspace } from "@draft-loop/domain";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it, vi } from "vitest";

import { failedAttemptCost } from "./failed-attempt-cost.js";
import {
  type AgentExecution,
  type Critique,
  createOrchestrationEngine,
  InMemoryRunStore,
} from "./index.js";
import { artifact, context, execution } from "./shared.test-support.js";

/** An author failure shaped like a provider's rejection of a billed response (#1967). */
function billedRejection(estimatedUsd: number | null) {
  return Object.assign(new Error("The provider did not complete the structured response."), {
    code: "invalid-response",
    retryable: true,
    billed: {
      usage: { inputTokens: 174_000, outputTokens: 32_768, totalTokens: 206_768 },
      cost: { estimatedUsd },
    },
  });
}

function harness(author: () => Promise<AgentExecution<DraftArtifact>>) {
  const store = new InMemoryRunStore();
  const authorCalls = vi.fn(author);
  const engine = createOrchestrationEngine({
    author: { execute: authorCalls },
    critic: {
      execute: async () => execution<Critique>({ findings: [] }, "openai", "critic-test"),
    },
    store,
    contextResolver: async () => context,
    now: () => "2026-08-12T10:00:00.000Z",
  });
  return { engine, store, authorCalls };
}

const start = (maxCostUsd?: number) => ({
  runId: "run-1",
  workspace: createWorkspace("workspace-1"),
  context,
  budget: { maxRounds: 3, ...(maxCostUsd === undefined ? {} : { maxCostUsd }) },
});

describe("a run stopped by an account out of credit", () => {
  it("continues its failed step when the person resumes it, and never by itself", async () => {
    let calls = 0;
    const { engine, authorCalls } = harness(async () => {
      calls += 1;
      if (calls === 1)
        throw Object.assign(new Error("No credit left."), {
          code: "quota-exhausted",
          retryable: false,
        });
      return execution(artifact("2026-08-12T10:00:00.000Z"), "anthropic", "author-test");
    });

    const failed = await engine.start(start());
    expect(failed).toMatchObject({
      state: "provider-error",
      lastError: { code: "quota-exhausted", retryable: false },
    });
    expect(authorCalls).toHaveBeenCalledTimes(1);

    const resumed = await engine.resume("run-1");
    expect(resumed.lastError).toBeNull();
    expect(resumed.artifact).not.toBeNull();
    expect(authorCalls).toHaveBeenCalledTimes(2);
  });
});

describe("cost of a failed attempt (#1967)", () => {
  it("records a rejected response's tokens and cost on the failed execution and the run", async () => {
    const { engine } = harness(async () => {
      throw billedRejection(1.1);
    });

    const failed = await engine.start(start());

    expect(failed.state).toBe("provider-error");
    expect(failed.totalCostUsd).toBeCloseTo(1.1, 9);
    expect(failed.executionHistory.at(-1)).toMatchObject({
      status: "failed",
      inputTokens: 174_000,
      outputTokens: 32_768,
      totalTokens: 206_768,
      estimatedUsd: 1.1,
    });
  });

  it("counts a failed attempt's cost toward the run's cost limit", async () => {
    let calls = 0;
    const { engine, authorCalls } = harness(async () => {
      calls += 1;
      if (calls === 1) throw billedRejection(2);
      return execution(artifact("2026-08-12T10:00:00.000Z"), "anthropic", "author-test");
    });

    const failed = await engine.start(start(1.5));
    const resumed = await engine.resume("run-1");

    expect(failed.totalCostUsd).toBe(2);
    expect(authorCalls).toHaveBeenCalledTimes(1);
    expect(resumed.totalCostUsd).toBe(2);
    expect((await engine.events("run-1")).map((event) => event.type)).toContain("budget.exhausted");
  });

  it("reads a malformed or missing billed usage as unbilled", () => {
    const unbilled = { inputTokens: 0, outputTokens: 0, totalTokens: 0, estimatedUsd: null };
    expect(failedAttemptCost(new Error("network"))).toEqual(unbilled);
    expect(failedAttemptCost(null)).toEqual(unbilled);
    expect(
      failedAttemptCost({ billed: { usage: { inputTokens: -1, outputTokens: 2 }, cost: {} } }),
    ).toEqual(unbilled);
    expect(
      failedAttemptCost({
        billed: { usage: { inputTokens: 1, outputTokens: 2 }, cost: { estimatedUsd: Number.NaN } },
      }),
    ).toEqual({ inputTokens: 1, outputTokens: 2, totalTokens: 3, estimatedUsd: null });
  });
});
