import { createWorkspace } from "@draft-loop/domain";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it, vi } from "vitest";

import {
  type Critique,
  createOrchestrationEngine,
  hasCompletedIndependentCritique,
  InMemoryRunStore,
  RunTransitionError,
} from "./index.js";
import { checksum, context, execution, text } from "./shared.test-support.js";

function artifact(createdAt: string, version = 1): DraftArtifact {
  return {
    schemaVersion: 1,
    id: `artifact-${version}`,
    version,
    parentVersionId: null,
    createdAt,
    language: "en",
    sections: [
      {
        id: "summary-1",
        title: "Summary",
        kind: "summary",
        order: 0,
        blocks: [{ id: "summary-block-1", type: "paragraph", text, claimIds: ["claim-1"] }],
      },
    ],
    claims: [
      {
        id: "claim-1",
        text,
        sectionId: "summary-1",
        blockId: "summary-block-1",
        substantive: true,
        status: "verified",
        evidence: [
          { sourcePath: "/local/candidate/resume.md", sourceChecksum: checksum, excerpt: text },
        ],
      },
    ],
    decisions: [],
  };
}

function harness(now: () => string = () => "2026-08-12T10:00:00.000Z") {
  const store = new InMemoryRunStore();
  let drafts = 0;
  let critiques = 0;
  const engine = createOrchestrationEngine({
    author: {
      execute: async () => {
        drafts += 1;
        return execution(artifact("2026-08-12T10:00:00.000Z", drafts), "anthropic", "author-test");
      },
    },
    critic: {
      execute: vi.fn(async () => {
        critiques += 1;
        if (critiques > 1) {
          throw Object.assign(new Error("The critic refused the request."), {
            code: "permission",
            retryable: false,
          });
        }
        return execution<Critique>({ findings: [] }, "openai", "critic-test");
      }),
    },
    store,
    contextResolver: async () => context,
    now,
  });
  return { engine, store };
}

const start = {
  runId: "run-1",
  workspace: createWorkspace("workspace-1"),
  context,
  budget: { maxRounds: 3 },
};

/** A run whose second version was written but never checked: the critic failed on it. */
async function uncheckedRun() {
  const { engine, store } = harness();
  await engine.start(start);
  await engine.requestRevision("run-1");
  const failed = await engine.resume("run-1");
  return { engine, store, failed };
}

describe("go back to the last checked version (#3684)", () => {
  it("brings back version 1 after the critic failed on version 2", async () => {
    const { engine, failed } = await uncheckedRun();
    expect(failed.state).toBe("provider-error");
    expect(failed.artifact?.version).toBe(2);
    expect(failed.checkedVersion?.artifact.version).toBe(1);

    const returned = await engine.returnToCheckedVersion("run-1");

    expect(returned.state).toBe("awaiting-approval");
    expect(returned.artifact?.version).toBe(1);
    expect(returned.round).toBe(1);
    expect(hasCompletedIndependentCritique(returned)).toBe(true);
    const events = await engine.events("run-1");
    expect(
      events.find((event) => event.type === "user.returned-to-checked-version")?.details,
    ).toMatchObject({ fromVersion: 2, toVersion: 1 });
    expect((await engine.approve("run-1")).state).toBe("approved");
  });

  it("repairs a run left awaiting approval on an unchecked version, from history alone", async () => {
    const { engine, store, failed } = await uncheckedRun();
    const { checkedVersion: _kept, ...legacy } = failed;
    await store.saveRun({
      ...legacy,
      state: "awaiting-approval",
      currentStep: null,
      lastError: null,
    });

    const returned = await engine.returnToCheckedVersion("run-1");

    expect(returned.artifact?.version).toBe(1);
    expect(hasCompletedIndependentCritique(returned)).toBe(true);
    expect((await engine.approve("run-1")).state).toBe("approved");
  });

  it("reopens a stopped run on its checked version, so it can still be approved (#3685)", async () => {
    const { engine } = harness();
    await engine.start(start);
    await engine.requestRevision("run-1");
    const stopped = await engine.stop("run-1");
    expect(stopped.state).toBe("stopped");

    const reopened = await engine.returnToCheckedVersion("run-1");

    expect(reopened.state).toBe("awaiting-approval");
    expect(reopened.artifact?.version).toBe(1);
    expect((await engine.approve("run-1")).state).toBe("approved");
  });

  it("keeps the person's set-aside mark until they take it back or the run moves on (#3687)", async () => {
    const { engine } = harness();
    await engine.start(start);
    await engine.requestRevision("run-1");
    await engine.stop("run-1");

    const aside = await engine.setAside("run-1", true);
    expect(aside.setAsideAt).toBe("2026-08-12T10:00:00.000Z");
    expect((await engine.setAside("run-1", false)).setAsideAt).toBeNull();
    await engine.setAside("run-1", true);
    expect((await engine.returnToCheckedVersion("run-1")).setAsideAt).toBeNull();
  });

  it("refuses to set aside a run that is still working or approved", async () => {
    const { engine } = harness();
    await engine.start(start);
    await engine.approve("run-1");
    await expect(engine.setAside("run-1", true)).rejects.toBeInstanceOf(RunTransitionError);
  });

  it("refuses a run whose current version is already checked", async () => {
    const { engine } = harness();
    await engine.start(start);
    await expect(engine.returnToCheckedVersion("run-1")).rejects.toBeInstanceOf(RunTransitionError);
  });
});

describe("working time of a run nobody held (#3746)", () => {
  /** A run whose revision was asked for at 10:05 and that no worker has taken since. */
  async function revisionNeverStarted() {
    const clock = { now: "2026-08-12T10:00:00.000Z" };
    const { engine } = harness(() => clock.now);
    await engine.start(start);
    clock.now = "2026-08-12T10:05:00.000Z";
    const revising = await engine.requestRevision("run-1");
    expect(revising.state).toBe("revising");
    return { engine, clock, worked: revising.durationAccounting?.activeDurationMs ?? 0 };
  }

  it("counts no working time for the wait when the run is stopped two hours later", async () => {
    const { engine, clock, worked } = await revisionNeverStarted();
    clock.now = "2026-08-12T12:05:00.000Z";

    const stopped = await engine.stop("run-1");

    expect(stopped.durationAccounting).toEqual({ activeDurationMs: worked, activeSince: null });
  });

  it("counts no working time for the wait when the run is paused two hours later", async () => {
    const { engine, clock, worked } = await revisionNeverStarted();
    clock.now = "2026-08-12T12:05:00.000Z";

    const paused = await engine.pause("run-1");

    expect(paused.durationAccounting).toEqual({ activeDurationMs: worked, activeSince: null });
  });

  it("still counts a step in flight when the run is stopped soon after its last save", async () => {
    const { engine, clock, worked } = await revisionNeverStarted();
    clock.now = "2026-08-12T10:07:00.000Z";

    const stopped = await engine.stop("run-1");

    expect(stopped.durationAccounting).toEqual({
      activeDurationMs: worked + 120_000,
      activeSince: null,
    });
  });
});
