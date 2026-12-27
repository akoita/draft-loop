import { createWorkspace } from "@draft-loop/domain";
import { applicationReadinessStoppingDecisionSchema } from "@draft-loop/schemas";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildApplicationReadinessStoppingDecision,
  type Critique,
  createOrchestrationEngine,
  InMemoryRunStore,
} from "./index.js";
import { artifact, context, execution } from "./shared.test-support.js";

// The WSL2 wall clock can step back about 1.2 s between drafting and approval.
const draftedAt = "2026-08-12T10:00:01.200Z";
const steppedBackAt = "2026-08-12T10:00:00.000Z";

function engine(store: InMemoryRunStore) {
  // No `now` option: each engine reads the (faked) wall clock, as a later
  // approval command does in a fresh process.
  return createOrchestrationEngine({
    author: {
      execute: async () =>
        execution(artifact(new Date().toISOString()), "anthropic", "author-test"),
    },
    critic: {
      execute: async () => execution<Critique>({ findings: [] }, "openai", "critic-test"),
    },
    store,
    contextResolver: async () => context,
  });
}

describe("readiness across a backward wall-clock step", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("never stamps the readiness decision before the artifact it evaluates", () => {
    const decision = buildApplicationReadinessStoppingDecision({
      artifact: artifact(draftedAt),
      context,
      critiqueFindings: [],
      round: 1,
      budget: { maxRounds: 3 },
      priorScoreHistory: [],
      createdAt: steppedBackAt,
    });

    expect(decision.createdAt).toBe(draftedAt);
    expect(decision.report.createdAt).toBe(draftedAt);
    expect(() => applicationReadinessStoppingDecisionSchema.parse(decision)).not.toThrow();
  });

  it("approves in a later engine whose clock reads earlier than the draft", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(draftedAt));
    const store = new InMemoryRunStore();
    const drafted = await engine(store).start({
      runId: "run-1",
      workspace: createWorkspace("workspace-1"),
      context,
      budget: { maxRounds: 3 },
    });
    expect(drafted.state).toBe("awaiting-approval");
    expect(drafted.artifact?.createdAt).toBe(draftedAt);

    vi.setSystemTime(new Date(steppedBackAt));
    const approved = await engine(store).approve("run-1");

    expect(approved).toMatchObject({ state: "approved", approval: "approved" });
    expect(approved.updatedAt).toBe(draftedAt);
    expect(approved.readinessDecision?.createdAt).toBe(draftedAt);
    expect(approved.readinessDecision?.report.createdAt).toBe(draftedAt);
  });
});
