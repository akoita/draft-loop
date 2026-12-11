import { describe, expect, it } from "vitest";

import { createStorageRunStore } from "./index.js";
import { runEventAuditRecords, runEventAuditType } from "./run-event-reads.js";

interface Row {
  readonly workspaceId: string;
  readonly eventType: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly payload: { readonly sequence: number };
}

const trail: readonly Row[] = [
  row("workspace-a", runEventAuditType, "run", "run-a", 1),
  row("workspace-a", "run-snapshot.appended", "run", "run-a", 7),
  row("workspace-a", runEventAuditType, "run", "run-b", 1),
  row("workspace-a", runEventAuditType, "run", "run-a", 2),
];

function row(
  workspaceId: string,
  eventType: string,
  entityType: string,
  entityId: string,
  sequence: number,
): Row {
  return { workspaceId, eventType, entityType, entityId, payload: { sequence } };
}

describe("a run's orchestration event records", () => {
  it("asks the storage for that run's events alone when it can", async () => {
    const queries: unknown[] = [];
    let wholeTrailReads = 0;
    const records = await runEventAuditRecords(
      {
        listAuditEvents: async () => {
          wholeTrailReads += 1;
          return trail;
        },
        auditEvents: {
          listEntityAuditEvents: async (query) => {
            queries.push(query);
            return trail.filter(
              (event) =>
                event.workspaceId === query.workspaceId &&
                event.eventType === query.eventType &&
                event.entityType === query.entityType &&
                event.entityId === query.entityId,
            );
          },
        },
      },
      "workspace-a",
      "run-a",
    );

    expect(records.map((event) => event.payload.sequence)).toEqual([1, 2]);
    expect(wholeTrailReads).toBe(0);
    expect(queries).toEqual([
      {
        workspaceId: "workspace-a",
        eventType: "orchestration.event",
        entityType: "run",
        entityId: "run-a",
      },
    ]);
  });

  it("filters the whole trail for a storage without the targeted read", async () => {
    const records = await runEventAuditRecords(
      { listAuditEvents: async () => trail },
      "workspace-a",
      "run-a",
    );
    expect(records.map((event) => event.payload.sequence)).toEqual([1, 2]);
  });
});

describe("the storage run store's events", () => {
  it("appends and lists a run's events without reading the workspace's whole trail", async () => {
    const values = new Map<string, string>([
      [
        "draft-loop:orchestration:run:run-a",
        JSON.stringify({ runId: "run-a", workspaceId: "workspace-a" }),
      ],
    ]);
    const appended: Row[] = [];
    let wholeTrailReads = 0;
    const store = createStorageRunStore({
      get: async (key: string) => values.get(key),
      set: async (key: string, value: string) => {
        values.set(key, value);
      },
      delete: async (key: string) => {
        values.delete(key);
      },
      appendAuditEvent: async (input: unknown) => {
        appended.push(input as unknown as Row);
        return input;
      },
      listAuditEvents: async () => {
        wholeTrailReads += 1;
        return [];
      },
      auditEvents: {
        listEntityAuditEvents: async (query: { eventType: string; entityId: string }) =>
          appended.filter(
            (event) => event.eventType === query.eventType && event.entityId === query.entityId,
          ) as never,
      },
    } as never);

    const event = {
      runId: "run-a",
      workspaceId: "workspace-a",
      type: "run.started",
      state: "drafting",
      round: 1,
      step: null,
      createdAt: "2026-12-11T00:00:00.000Z",
    } as const;
    const first = await store.appendEvent({ ...event, id: "run-a:event:1" } as never);
    const second = await store.appendEvent({ ...event, id: "run-a:event:2" } as never);

    expect([first.sequence, second.sequence]).toEqual([1, 2]);
    expect((await store.listEvents("run-a")).map((listed) => listed.sequence)).toEqual([1, 2]);
    expect(wholeTrailReads).toBe(0);
  });
});
