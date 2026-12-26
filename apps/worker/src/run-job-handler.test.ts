import type { ApplicationService } from "@draft-loop/application";
import type { RunSnapshot } from "@draft-loop/orchestrator";
import { describe, expect, it, vi } from "vitest";

import { createRunJobHandler, type RunJobOutcome } from "./run-job-handler.js";

const job = { tenantId: "tenant-a", workspaceId: "workspace-1", runId: "run-1" };
const now = new Date("2026-10-21T12:00:00.000Z");
const root = "/tenants/tenant-a/workspaces/workspace-1";

const budgetCeiling = { maxRounds: 5, maxCostUsd: 3, maxDurationMs: 1_800_000 };
const withinCeiling = { maxRounds: 3, maxCostUsd: 2, maxDurationMs: 600_000 };

/** Only the fields the handler reads; the rest of a snapshot does not matter here. */
function snapshot(
  state: string,
  lastError: object | null = null,
  budget: object = withinCeiling,
): RunSnapshot {
  return {
    runId: job.runId,
    workspaceId: job.workspaceId,
    state,
    lastError,
    budget,
    artifact: {},
  } as RunSnapshot;
}

const usageLimit = (usageLimitResetsAt?: string) => ({
  code: "usage-limit",
  retryable: true,
  ...(usageLimitResetsAt === undefined ? {} : { usageLimitResetsAt }),
});

type Service = Pick<ApplicationService, "status" | "resume">;

async function handle(status: RunSnapshot | undefined, resumed?: RunSnapshot) {
  const service = {
    status: vi.fn<Service["status"]>(async () => status),
    resume: vi.fn<Service["resume"]>(async () => {
      if (resumed === undefined) throw new Error("unexpected resume");
      return resumed;
    }),
  };
  const requeue = vi.fn(async (_startAfter: Date) => undefined);
  const outcomes: RunJobOutcome[] = [];
  const handler = createRunJobHandler({
    serviceFor: () => service,
    workspaceRoot: (queued) => `/tenants/${queued.tenantId}/workspaces/${queued.workspaceId}`,
    allowProviderData: true,
    budgetCeiling,
    now: () => now,
    onOutcome: (_job, outcome) => outcomes.push(outcome),
  });
  await handler(job, { requeue });
  return { service, requeue, outcome: outcomes[0] };
}

describe("run job handler", () => {
  it("resumes an active run in its workspace until it awaits the person", async () => {
    const { service, requeue, outcome } = await handle(
      snapshot("drafting"),
      snapshot("awaiting-approval"),
    );

    expect(outcome).toBe("advanced");
    expect(service.status).toHaveBeenCalledWith({ root, runId: "run-1" });
    expect(service.resume).toHaveBeenCalledWith({
      root,
      runId: "run-1",
      allowProviderData: true,
    });
    expect(requeue).not.toHaveBeenCalled();
  });

  it("hands the run the deployment's fallback critic for its job (#3131)", async () => {
    const criticFallback = {
      company: "anthropic",
      modelId: "claude-haiku-5-5",
      permitted: async () => true,
    };
    const service = {
      status: vi.fn<Service["status"]>(async () => snapshot("drafting")),
      resume: vi.fn<Service["resume"]>(async () => snapshot("awaiting-approval")),
    };
    const criticFallbackFor = vi.fn(() => criticFallback);
    const handler = createRunJobHandler({
      serviceFor: () => service,
      workspaceRoot: () => root,
      allowProviderData: true,
      budgetCeiling,
      now: () => now,
      criticFallbackFor,
    });
    await handler(job, { requeue: async () => undefined });

    expect(criticFallbackFor).toHaveBeenCalledWith(job);
    expect(service.resume).toHaveBeenCalledWith(expect.objectContaining({ criticFallback }));
  });

  it("offers the run its extra, and checks the ceiling without it (#4139)", async () => {
    const offer = { costUsd: 2, durationMs: 60_000 };
    const continued = {
      ...snapshot("drafting"),
      budget: {
        ...budgetCeiling,
        maxCostUsd: budgetCeiling.maxCostUsd + offer.costUsd,
        maxDurationMs: budgetCeiling.maxDurationMs + offer.durationMs,
      },
      draftContinuation: { ...offer, at: now.toISOString() },
    };
    const service = {
      status: vi.fn<Service["status"]>(async () => continued),
      resume: vi.fn<Service["resume"]>(async () => snapshot("awaiting-approval")),
    };
    const handler = createRunJobHandler({
      serviceFor: () => service,
      workspaceRoot: () => root,
      allowProviderData: true,
      budgetCeiling,
      now: () => now,
      draftContinuationFor: () => offer,
    });
    await handler(job, { requeue: async () => undefined });

    expect(service.resume).toHaveBeenCalledWith(
      expect.objectContaining({ draftContinuation: offer }),
    );
  });

  it("hands the run its span recorder and waits for its saves, also when the step throws", async () => {
    const flushed: string[] = [];
    const tracer = { startSpan: vi.fn() };
    const service = {
      status: vi.fn<Service["status"]>(async () => snapshot("drafting")),
      resume: vi.fn<Service["resume"]>(async () => snapshot("awaiting-approval")),
    };
    const handler = createRunJobHandler({
      serviceFor: () => service,
      workspaceRoot: () => root,
      allowProviderData: true,
      budgetCeiling,
      spansFor: (queued) => ({
        tracer,
        flush: async () => {
          flushed.push(queued.runId);
        },
      }),
    });

    await handler(job, { requeue: async () => undefined });
    expect(service.resume).toHaveBeenCalledWith({
      root,
      runId: "run-1",
      allowProviderData: true,
      tracer,
    });
    expect(flushed).toEqual(["run-1"]);

    service.resume.mockRejectedValueOnce(new Error("the step failed"));
    await expect(handler(job, { requeue: async () => undefined })).rejects.toThrow(
      "the step failed",
    );
    expect(flushed).toEqual(["run-1", "run-1"]);
  });

  it("records the critic's verdict as an evaluate_run span when a draft reaches review (#3240)", async () => {
    const end = vi.fn();
    const tracer = { startSpan: vi.fn(() => ({ setAttributes: vi.fn(), end })) };
    const reviewed = {
      ...snapshot("awaiting-approval"),
      round: 1,
      findings: [],
      executionHistory: [],
      latestEvaluation: null,
      totalCostUsd: 0.2,
    } as RunSnapshot;
    const service = {
      status: vi.fn<Service["status"]>(async () => snapshot("drafting")),
      resume: vi.fn<Service["resume"]>(async () => reviewed),
    };
    const handler = createRunJobHandler({
      serviceFor: () => service,
      workspaceRoot: () => root,
      allowProviderData: true,
      budgetCeiling,
      spansFor: () => ({ tracer, flush: async () => undefined }),
    });

    await handler(job, { requeue: async () => undefined });
    expect(tracer.startSpan).toHaveBeenCalledWith(
      "evaluate_run",
      expect.objectContaining({
        "draftloop.quality.state": "awaiting-approval",
        "draftloop.quality.ready": false,
        "draftloop.estimated_usd": 0.2,
      }),
    );
    expect(end).toHaveBeenCalledWith("ok");

    service.status.mockResolvedValueOnce(reviewed);
    tracer.startSpan.mockClear();
    await handler(job, { requeue: async () => undefined });
    expect(tracer.startSpan).not.toHaveBeenCalled();
  });

  it("drafts the next round of a run the person sent back for revision", async () => {
    const { service, outcome } = await handle(snapshot("revising"), snapshot("awaiting-approval"));

    expect(outcome).toBe("advanced");
    expect(service.resume).toHaveBeenCalledOnce();
  });

  it("continues a run whose pause the person lifted, from the state of its step", async () => {
    const { service, outcome } = await handle(snapshot("reviewing"), snapshot("awaiting-approval"));

    expect(outcome).toBe("advanced");
    expect(service.resume).toHaveBeenCalledOnce();
  });

  it.each([
    ["more rounds", { ...withinCeiling, maxRounds: 6 }],
    ["a higher cost limit", { ...withinCeiling, maxCostUsd: 3.5 }],
    ["no cost limit", { maxRounds: 3, maxDurationMs: 600_000 }],
    ["no duration limit", { maxRounds: 3, maxCostUsd: 2 }],
  ])("does not execute a run saved with %s than the ceiling allows", async (_label, budget) => {
    const { service, outcome } = await handle(snapshot("drafting", null, budget));

    expect(outcome).toBe("over-ceiling");
    expect(service.resume).not.toHaveBeenCalled();
  });

  it("retries a failed step through resume, which applies the step's retry rules", async () => {
    const { service, outcome } = await handle(
      snapshot("provider-error", { code: "timeout", retryable: true }),
      snapshot("awaiting-approval"),
    );

    expect(outcome).toBe("advanced");
    expect(service.resume).toHaveBeenCalledTimes(1);
  });

  it("queues the run again after a rate limit, no earlier than the provider's retry time", async () => {
    const rateLimit = (retryNotBefore?: string) => ({
      code: "rate-limit",
      retryable: true,
      ...(retryNotBefore === undefined ? {} : { retryNotBefore }),
    });
    const oneMinute = new Date(now.getTime() + 60_000);
    const short = await handle(
      snapshot("reviewing"),
      snapshot("provider-error", rateLimit("2026-10-21T12:00:05.000Z")),
    );
    const unnamed = await handle(snapshot("reviewing"), snapshot("provider-error", rateLimit()));
    const later = await handle(
      snapshot("reviewing"),
      snapshot("provider-error", rateLimit("2026-10-21T12:03:00.000Z")),
    );

    expect(short.outcome).toBe("rescheduled");
    expect(short.requeue).toHaveBeenCalledWith(oneMinute);
    expect(unnamed.requeue).toHaveBeenCalledWith(oneMinute);
    expect(later.requeue).toHaveBeenCalledWith(new Date("2026-10-21T12:03:00.000Z"));
  });

  it.each(["timeout", "transient", "invalid-response"])(
    "queues the run again after a retryable %s, after a short wait",
    async (code) => {
      const tenSeconds = new Date(now.getTime() + 10_000);
      const { outcome, requeue } = await handle(
        snapshot("drafting"),
        snapshot("provider-error", { code, retryable: true }),
      );
      const later = await handle(
        snapshot("drafting"),
        snapshot("provider-error", {
          code,
          retryable: true,
          retryNotBefore: "2026-10-21T12:00:30.000Z",
        }),
      );

      expect(outcome).toBe("rescheduled");
      expect(requeue).toHaveBeenCalledWith(tenSeconds);
      expect(later.requeue).toHaveBeenCalledWith(new Date("2026-10-21T12:00:30.000Z"));
    },
  );

  it("leaves a run in provider-error once its step has no retries left, or for the person to fix", async () => {
    const exhausted = await handle(
      snapshot("reviewing"),
      snapshot("provider-error", { code: "rate-limit", retryable: false }),
    );
    const rejected = await handle(
      snapshot("drafting"),
      snapshot("provider-error", { code: "invalid-response", retryable: false }),
    );
    const credential = await handle(
      snapshot("reviewing"),
      snapshot("provider-error", { code: "authentication", retryable: true }),
    );
    const credit = await handle(
      snapshot("reviewing"),
      snapshot("provider-error", { code: "quota-exhausted", retryable: false }),
    );

    for (const { outcome, requeue } of [exhausted, rejected, credential, credit]) {
      expect(outcome).toBe("advanced");
      expect(requeue).not.toHaveBeenCalled();
    }
  });

  it.each(["awaiting-approval", "approved", "exported", "stopped"])(
    "leaves a %s run alone",
    async (state) => {
      const { service, outcome } = await handle(snapshot(state));

      expect(outcome).toBe("settled");
      expect(service.resume).not.toHaveBeenCalled();
    },
  );

  it("finishes a budget stop an earlier job left half done (#3639)", async () => {
    const { service, outcome } = await handle(
      snapshot("budget-exhausted"),
      snapshot("awaiting-approval"),
    );

    expect(outcome).toBe("advanced");
    expect(service.resume).toHaveBeenCalledTimes(1);
  });

  it("leaves a run that reached its limit before a first draft as it is (#4121)", async () => {
    const { service, outcome } = await handle({ ...snapshot("budget-exhausted"), artifact: null });

    expect(outcome).toBe("settled");
    expect(service.resume).not.toHaveBeenCalled();
  });

  it("leaves a run the person paused for them to resume", async () => {
    const { service, outcome } = await handle(snapshot("paused"));

    expect(outcome).toBe("held");
    expect(service.resume).not.toHaveBeenCalled();
  });

  it("completes a job whose run no longer exists", async () => {
    const { service, outcome } = await handle(undefined);

    expect(outcome).toBe("missing");
    expect(service.resume).not.toHaveBeenCalled();
  });

  it("queues the run again for the reset time when a usage limit pauses it", async () => {
    const resetsAt = "2026-10-21T15:30:00.000Z";
    const { requeue, outcome } = await handle(
      snapshot("reviewing"),
      snapshot("paused", usageLimit(resetsAt)),
    );

    expect(outcome).toBe("rescheduled");
    expect(requeue).toHaveBeenCalledWith(new Date(resetsAt));
  });

  it("waits a fixed time when a usage limit names no reset time, or one already past", async () => {
    const fallback = new Date(now.getTime() + 15 * 60 * 1000);

    const unnamed = await handle(snapshot("drafting"), snapshot("paused", usageLimit()));
    const past = await handle(
      snapshot("drafting"),
      snapshot("paused", usageLimit("2026-10-21T11:00:00.000Z")),
    );

    expect(unnamed.requeue).toHaveBeenCalledWith(fallback);
    expect(past.requeue).toHaveBeenCalledWith(fallback);
  });

  it("holds an early job for a usage-limited run until the reset time", async () => {
    const resetsAt = "2026-10-21T13:00:00.000Z";
    const { service, requeue, outcome } = await handle(snapshot("paused", usageLimit(resetsAt)));

    expect(outcome).toBe("rescheduled");
    expect(requeue).toHaveBeenCalledWith(new Date(resetsAt));
    expect(service.resume).not.toHaveBeenCalled();
  });

  it("resumes a usage-limited run once its reset time has passed", async () => {
    const { service, outcome } = await handle(
      snapshot("paused", usageLimit("2026-10-21T11:59:00.000Z")),
      snapshot("awaiting-approval"),
    );

    expect(outcome).toBe("advanced");
    expect(service.resume).toHaveBeenCalledTimes(1);
  });

  it("pauses an active run without consent, and calls no provider", async () => {
    const consentCase = async (state: RunSnapshot) => {
      const service = {
        status: vi.fn<Service["status"]>(async () => state),
        resume: vi.fn<Service["resume"]>(async () => state),
        lifecycle: vi.fn<ApplicationService["lifecycle"]>(async () => snapshot("paused")),
      };
      const outcomes: RunJobOutcome[] = [];
      const consentFor = vi.fn(async () => false);
      const handler = createRunJobHandler({
        serviceFor: () => service,
        workspaceRoot: () => root,
        allowProviderData: true,
        budgetCeiling,
        consentFor,
        now: () => now,
        onOutcome: (_job, outcome) => outcomes.push(outcome),
      });
      await handler(job, { requeue: async () => undefined });
      expect(consentFor).toHaveBeenCalledWith(job);
      expect(service.resume).not.toHaveBeenCalled();
      return { outcome: outcomes[0], lifecycle: service.lifecycle };
    };

    const drafting = await consentCase(snapshot("drafting"));
    expect(drafting.outcome).toBe("consent-required");
    expect(drafting.lifecycle).toHaveBeenCalledWith({ root, runId: job.runId, action: "pause" });
    // A run past its usage limit is already paused, and a failed step awaits the person.
    for (const state of [
      snapshot("paused", usageLimit("2026-10-21T11:59:00.000Z")),
      snapshot("provider-error"),
    ]) {
      const held = await consentCase(state);
      expect(held.outcome).toBe("consent-required");
      expect(held.lifecycle).not.toHaveBeenCalled();
    }
  });

  it("pauses an active run whose material is quarantined, and calls no provider", async () => {
    const quarantined = [
      { kind: "job-source" as const, resultId: "result-1", signals: ["instruction-override"] },
    ];
    const quarantineCase = async (state: RunSnapshot, flagged: typeof quarantined) => {
      const service = {
        status: vi.fn<Service["status"]>(async () => state),
        resume: vi.fn<Service["resume"]>(async () => snapshot("awaiting-approval")),
        lifecycle: vi.fn<ApplicationService["lifecycle"]>(async () => snapshot("paused")),
      };
      const outcomes: RunJobOutcome[] = [];
      const reported: unknown[] = [];
      const handler = createRunJobHandler({
        serviceFor: () => service,
        workspaceRoot: () => root,
        allowProviderData: true,
        budgetCeiling,
        quarantinedFor: async () => flagged,
        onQuarantined: (_job, material) => reported.push(material),
        now: () => now,
        onOutcome: (_job, outcome) => outcomes.push(outcome),
      });
      await handler(job, { requeue: async () => undefined });
      return { service, outcome: outcomes[0], reported };
    };

    const drafting = await quarantineCase(snapshot("drafting"), quarantined);
    expect(drafting.outcome).toBe("material-quarantined");
    expect(drafting.service.resume).not.toHaveBeenCalled();
    expect(drafting.service.lifecycle).toHaveBeenCalledWith({
      root,
      runId: job.runId,
      action: "pause",
    });
    expect(drafting.reported).toEqual([quarantined]);

    // A failed step awaits the person and stays as it is; a release lets the next job resume.
    const failed = await quarantineCase(snapshot("provider-error"), quarantined);
    expect(failed.outcome).toBe("material-quarantined");
    expect(failed.service.lifecycle).not.toHaveBeenCalled();
    const released = await quarantineCase(snapshot("drafting"), []);
    expect(released.outcome).toBe("advanced");
    expect(released.service.resume).toHaveBeenCalledOnce();
    expect(released.reported).toEqual([]);
  });

  it("ends a job for an erased record quietly, before reading the run or calling a provider", async () => {
    const service = {
      status: vi.fn<Service["status"]>(async () => snapshot("drafting")),
      resume: vi.fn<Service["resume"]>(async () => snapshot("awaiting-approval")),
    };
    const erased = new Set(["workspace-1"]);
    const outcomes: RunJobOutcome[] = [];
    const handler = createRunJobHandler({
      serviceFor: () => service,
      workspaceRoot: () => root,
      allowProviderData: true,
      budgetCeiling,
      recordErased: async (queued) => erased.has(queued.workspaceId),
      onOutcome: (_job, outcome) => outcomes.push(outcome),
    });

    await handler(job, { requeue: async () => undefined });
    expect(outcomes).toEqual(["record-erased"]);
    expect(service.status).not.toHaveBeenCalled();
    expect(service.resume).not.toHaveBeenCalled();

    erased.clear();
    await handler(job, { requeue: async () => undefined });
    expect(outcomes).toEqual(["record-erased", "advanced"]);
  });

  it("lets a failed resume fail the job, so the queue retries it", async () => {
    const service = {
      status: async () => snapshot("drafting"),
      resume: async () => {
        throw new Error("worker lost its provider connection");
      },
    };
    const handler = createRunJobHandler({
      serviceFor: () => service,
      workspaceRoot: () => root,
      allowProviderData: true,
      budgetCeiling,
    });

    await expect(handler(job, { requeue: async () => undefined })).rejects.toThrow(
      "worker lost its provider connection",
    );
  });
  describe("run credits", () => {
    function withCredits(status: RunSnapshot, resumed: RunSnapshot | undefined, refunded = false) {
      const service = {
        status: vi.fn<Service["status"]>(async () => status),
        resume: vi.fn<Service["resume"]>(async () => {
          if (resumed === undefined) throw new Error("unexpected resume");
          return resumed;
        }),
      };
      const events: string[] = [];
      const credits = {
        refunded: vi.fn(async () => refunded),
        afterJob: vi.fn(async (_job: unknown, outcome: string, run?: RunSnapshot) => {
          events.push(`credits:${outcome}:${run?.state}`);
        }),
      };
      const handler = createRunJobHandler({
        serviceFor: () => service,
        workspaceRoot: () => root,
        allowProviderData: true,
        budgetCeiling,
        credits,
        onOutcome: (_job, outcome) => events.push(`outcome:${outcome}`),
      });
      return { service, credits, events, handler };
    }

    it("hands the credits the outcome and the run as the job last read it, after its own log", async () => {
      const { credits, events, handler } = withCredits(
        snapshot("drafting"),
        snapshot("awaiting-approval"),
      );

      await handler(job, { requeue: async () => undefined });

      expect(events).toEqual(["outcome:advanced", "credits:advanced:awaiting-approval"]);
      expect(credits.afterJob).toHaveBeenCalledWith(job, "advanced", expect.anything());
    });

    it("does not execute a run whose reservation was refunded", async () => {
      const { service, events, handler } = withCredits(
        snapshot("provider-error", { code: "timeout", retryable: true }),
        snapshot("awaiting-approval"),
        true,
      );

      await handler(job, { requeue: async () => undefined });

      expect(events).toEqual(["outcome:credits-closed", "credits:credits-closed:undefined"]);
      expect(service.status).not.toHaveBeenCalled();
      expect(service.resume).not.toHaveBeenCalled();
    });

    it("lets a failure to settle fail the job, so the queue retries it", async () => {
      const { credits, handler } = withCredits(snapshot("awaiting-approval"), undefined);
      credits.afterJob.mockRejectedValueOnce(new Error("ledger unavailable"));

      await expect(handler(job, { requeue: async () => undefined })).rejects.toThrow(
        "ledger unavailable",
      );
    });
  });
});
