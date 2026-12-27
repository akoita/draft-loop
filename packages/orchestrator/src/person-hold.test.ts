import { createWorkspace } from "@draft-loop/domain";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import {
  type AgentExecution,
  type Critique,
  createOrchestrationEngine,
  InMemoryRunStore,
} from "./index.js";
import { artifact, context, execution } from "./shared.test-support.js";

/** A provider call that waits until the test lets it answer, and says when it started. */
function gatedCall<T>(answer: () => AgentExecution<T>) {
  let release: () => void = () => undefined;
  let started: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const entered = new Promise<void>((resolve) => {
    started = resolve;
  });
  let calls = 0;
  const execute = async (): Promise<AgentExecution<T>> => {
    calls += 1;
    started();
    await gate;
    return answer();
  };
  return { execute, entered, release, calls: () => calls };
}

/** One store shared by a worker's engine and the API's engine, as in the hosted stack. */
function engines(
  critic: () => Promise<AgentExecution<Critique>>,
  author?: () => Promise<AgentExecution<DraftArtifact>>,
) {
  const store = new InMemoryRunStore();
  const options = {
    author: {
      execute:
        author ??
        (async () => execution(artifact("2026-08-12T10:00:00.000Z"), "anthropic", "author-test")),
    },
    critic: { execute: critic },
    store,
    contextResolver: async () => context,
    now: () => "2026-08-12T10:00:00.000Z",
  };
  return {
    store,
    worker: createOrchestrationEngine(options),
    api: createOrchestrationEngine(options),
  };
}

const request = {
  runId: "run-1",
  workspace: createWorkspace("workspace-1"),
  context,
  budget: { maxRounds: 3 },
};

describe("a person's stop during a running step", () => {
  it("keeps the run stopped when the critic answers after Stop", async () => {
    const critic = gatedCall(() => execution<Critique>({ findings: [] }, "openai", "critic-test"));
    const { store, worker, api } = engines(critic.execute);

    const running = worker.start(request);
    await critic.entered;
    expect((await api.stop("run-1")).state).toBe("stopped");
    critic.release();

    const answered = await running;
    expect(answered.state).toBe("stopped");
    expect((await store.loadRun("run-1"))?.state).toBe("stopped");
    expect(critic.calls()).toBe(1);
    // The finished call is still recorded, so a resume of another run never repeats it.
    expect(await store.findCompletedExecution("run-1", 1, "critic")).toBeDefined();
  });

  it("keeps the run stopped when the critic fails after Stop, so no retry is queued", async () => {
    const critic = gatedCall<Critique>(() => {
      throw Object.assign(new Error("rejected"), { code: "invalid-response", retryable: true });
    });
    const { store, worker, api } = engines(critic.execute);

    const running = worker.start(request);
    await critic.entered;
    await api.stop("run-1");
    critic.release();

    const answered = await running;
    expect(answered.state).toBe("stopped");
    expect(answered.lastError).toBeNull();
    expect((await store.loadRun("run-1"))?.state).toBe("stopped");
  });

  it("keeps a pause made during the step, and a later resume carries on", async () => {
    const critic = gatedCall(() => execution<Critique>({ findings: [] }, "openai", "critic-test"));
    const { store, worker, api } = engines(critic.execute);

    const running = worker.start(request);
    await critic.entered;
    expect((await api.pause("run-1")).state).toBe("paused");
    critic.release();
    expect((await running).state).toBe("paused");

    const resumed = await api.resume("run-1", { context });
    expect(resumed.state).toBe("awaiting-approval");
    expect((await store.loadRun("run-1"))?.state).toBe("awaiting-approval");
  });
});
