import type { ContextSnapshot } from "@draft-loop/domain";
import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import type { AuditEvent } from "@draft-loop/storage";
import { createMemoryAccomplishmentLedgerStore } from "@draft-loop/storage/accomplishment-ledgers";
import { fixtureAccomplishmentLedger } from "@draft-loop/storage/accomplishment-ledgers-conformance";
import { describe, expect, it } from "vitest";

import { type RunCvSelectionHookDependencies, runCvSelectionHook } from "./run-cv-selection.js";
import { cvSelectionRestoreEventType } from "./run-cv-selection-restore.js";
import type { GradeCall } from "./run-requirement-evidence-grade.js";

// Fictional roles, accomplishments and requirements only (#3786).
const reference = { profileId: "profile-1", version: 5, checksum: "a".repeat(64) };
const context = {
  candidateProfileReference: reference,
  requirements: [{ id: "r-billing", text: "Event sourcing for billing", priority: "critical" }],
} as unknown as Pick<ContextSnapshot, "requirements" | "candidateProfileReference">;
const facts = [
  { id: "fact-role", subjectId: "employment-1", category: "role" as const, value: "Engineer" },
  { id: "fact-date", subjectId: "employment-1", category: "date" as const, value: "2020 - 2024" },
];
const supports: GradeCall = async () =>
  ({
    output: {
      grades: [{ requirementId: "r-billing", chunkId: "a1", grade: "supports", reason: "Did it." }],
    },
    usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    cost: { estimatedUsd: 0.002 },
  }) as unknown as ModelResponse<JsonObject>;
const neverGrade: GradeCall = async () => {
  throw new Error("A restored selection must not grade again.");
};

/** One shared history and ledger store; each `hook()` is a fresh worker process. */
async function history(refusedReads = 0) {
  let refused = refusedReads;
  const events: AuditEvent[] = [];
  const ledgers = createMemoryAccomplishmentLedgerStore();
  await ledgers.insert("ws", fixtureAccomplishmentLedger(1, 5));
  const hook = (workspaceId = "ws") => {
    const deps: RunCvSelectionHookDependencies = {
      storage: {
        appendAuditEvent: async (event) => {
          events.push(event as AuditEvent);
          return event as never;
        },
        auditEvents: {
          findLatestAuditEvent: async (query) => {
            if (refused > 0) {
              refused -= 1;
              throw new Error("connection refused");
            }
            return events.findLast(
              (event) =>
                event.workspaceId === query.workspaceId &&
                event.eventType === query.eventType &&
                event.entityType === query.entityType &&
                event.entityId === query.entityId,
            );
          },
          listEntityAuditEvents: async () => [],
          verifyAuditChain: async () => ({ valid: true }) as never,
        },
        accomplishmentLedgers: ledgers,
      },
      workspaceId,
      context,
      loadFacts: async () => facts,
      now: () => "2026-12-06T10:00:00.000Z",
      retry: { delaysMs: [] },
    };
    const created = runCvSelectionHook(deps, true);
    if (created === undefined) throw new Error("The selection setting is on.");
    return created;
  };
  return { events, ledgers, hook };
}

const snapshot = (
  hook: ReturnType<Awaited<ReturnType<typeof history>>["hook"]>,
  runId: string,
) => ({
  author: hook.forAuthor(runId),
  mustInclude: hook.mustInclude(runId),
  kept: hook.kept(runId),
  // The same fills, evidence included, since the resumed worker reads the facts again (#3895).
  fills: hook.fills?.(runId),
  ledgerEntries: hook.ledgerEntries(runId),
});

describe("restoring a run's CV selection on a fresh worker", () => {
  it("gives a resumed worker the same inputs without grading again", async () => {
    const { hook, events } = await history();
    const first = hook();
    await first.select("run-1", supports);
    const before = snapshot(first, "run-1");
    expect(before.mustInclude?.map(({ id }) => id)).toEqual(["a1"]);

    const resumed = hook();
    expect(snapshot(resumed, "run-1").mustInclude).toBeUndefined();
    expect(await resumed.restore("run-1")).toBe("restored");
    expect(snapshot(resumed, "run-1")).toEqual(before);
    expect(await resumed.restore("run-1")).toBe("in-memory");

    // A resumed plan step reads the recorded selection back instead of billing a second grade.
    const replanned = hook();
    expect(await replanned.select("run-1", neverGrade)).toBeUndefined();
    expect(snapshot(replanned, "run-1")).toEqual(before);
    expect(events.filter(({ eventType }) => eventType === "run.cv-selection")).toHaveLength(1);
  });

  it("uses the latest of duplicate selection events", async () => {
    const { hook, events } = await history();
    await hook().select("run-1", supports);
    const recorded = events[0];
    if (recorded === undefined) throw new Error("The selection was recorded.");
    events.push({ ...recorded, id: "second" });
    expect(await hook().restore("run-1")).toBe("restored");
  });

  it("keeps the pinned ledger version when a newer correction exists", async () => {
    const { hook, ledgers } = await history();
    await hook().select("run-1", supports);
    const corrected = fixtureAccomplishmentLedger(2, 5, { parentVersion: 1 });
    const entry = corrected.entries[0];
    if (entry === undefined) throw new Error("The fixture has an entry.");
    await ledgers.insert("ws", {
      ...corrected,
      entries: [
        { ...entry, action: { ...entry.action, value: "A later, corrected wording" } as never },
      ],
    });
    const resumed = hook();
    expect(await resumed.restore("run-1")).toBe("restored");
    expect(resumed.mustInclude("run-1")?.[0]?.action.value).toBe("Moved billing to event sourcing");
  });

  it("drops an entry a later correction restricted and records a degraded restore", async () => {
    const { hook, ledgers, events } = await history();
    await hook().select("run-1", supports);
    const corrected = fixtureAccomplishmentLedger(2, 5, { parentVersion: 1 });
    const entry = corrected.entries[0];
    if (entry === undefined) throw new Error("The fixture has an entry.");
    await ledgers.insert("ws", {
      ...corrected,
      entries: [
        {
          ...entry,
          review: { wrong: false, usage: "interview-only", reviewedAt: "2026-12-07T10:00:00.000Z" },
        },
      ],
    });
    const resumed = hook();
    expect(await resumed.restore("run-1")).toBe("degraded");
    expect(resumed.mustInclude("run-1")).toEqual([]);
    expect(resumed.forAuthor("run-1")).toBeUndefined();
    const degraded = events.find(({ eventType }) => eventType === cvSelectionRestoreEventType);
    expect(degraded?.payload).toEqual({ status: "degraded", reason: "entries-restricted" });
  });

  it("degrades without inputs when the pinned ledger version is gone", async () => {
    const { hook, events } = await history();
    await hook().select("run-1", supports);
    const recorded = events[0];
    if (recorded === undefined) throw new Error("The selection was recorded.");
    const payload = recorded.payload as { selection: { ledger: { version: number } } };
    events.push({
      ...recorded,
      id: "pinned-elsewhere",
      payload: {
        ...payload,
        selection: { ...payload.selection, ledger: { id: "ledger-1", version: 9 } },
      } as never,
    });
    const resumed = hook();
    expect(await resumed.restore("run-1")).toBe("degraded");
    expect(snapshot(resumed, "run-1").mustInclude).toBeUndefined();
    expect(events.at(-1)?.payload).toEqual({ status: "degraded", reason: "ledger-missing" });
    // A record the run cannot use leaves no selection, so the plan step selects again (#3810).
    await resumed.select("run-1", supports);
    expect(snapshot(resumed, "run-1").mustInclude).toBeDefined();
  });

  it("selects when the read-back was refused, and asks again at the next step (#3810)", async () => {
    const refusedOnce = await history(1);
    const fresh = refusedOnce.hook();
    await fresh.select("run-1", supports);
    expect(snapshot(fresh, "run-1").mustInclude).toBeDefined();
    expect(
      refusedOnce.events.filter(({ eventType }) => eventType === "run.cv-selection"),
    ).toHaveLength(1);

    const refusedAgain = await history(1);
    const resumed = refusedAgain.hook();
    expect(await resumed.restore("run-1")).toBe("degraded");
    expect(await resumed.restore("run-1")).toBe("none");
  });

  it("restores nothing for a run that recorded no selection or another workspace's run", async () => {
    const { hook } = await history();
    expect(await hook().restore("run-unknown")).toBe("none");
    await hook().select("run-1", supports);
    const otherTenant = hook("ws-other");
    expect(await otherTenant.restore("run-1")).toBe("none");
    expect(otherTenant.mustInclude("run-1")).toBeUndefined();
  });
});
