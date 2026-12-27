import { describe, expect, it } from "vitest";
import { snapshotRowChecksum, startAuditChainWalk } from "./audit-chain-verification.js";
import { auditEventChecksum, payloadChecksum, serialize } from "./audit-event-write.js";
import type { JsonValue } from "./ports/workspace.js";
import { runSnapshotAuditEventType, runSnapshotRef } from "./run-snapshot-audit.js";

const workspaceId = "workspace-1";
const at = "2026-10-15T10:00:00.000Z";
type Row = Record<string, unknown>;

function snapshotRow(index: number): Row {
  const row: Row = {
    workspace_id: workspaceId,
    run_id: "run-1",
    context_snapshot_id: "context-1",
    state: "drafting",
    round: 1,
    current_step: "author",
    budget_json: '{"maxRounds":3}',
    artifact_id: null,
    approval: "pending",
    total_cost_usd: index / 100,
    started_at: at,
    updated_at: at,
    last_error_json: null,
    payload_json: serialize({ index }),
  };
  return { ...row, record_checksum: snapshotRowChecksum(row) };
}

/** The stored rows of a chain whose events hold `payloads`, each about a run snapshot. */
function eventRows(payloads: readonly JsonValue[]): Row[] {
  let previousEventChecksum: string | null = null;
  return payloads.map((payload, index) => {
    const id = `event-${index + 1}`;
    const checksum = payloadChecksum(payload);
    const eventChecksum: string = auditEventChecksum({
      createdAt: at,
      entityId: "run-1",
      entityType: "run-snapshot",
      eventType: runSnapshotAuditEventType,
      id,
      payloadChecksum: checksum,
      previousEventChecksum,
      workspaceId,
    });
    const row = {
      sequence: index + 1,
      id,
      event_type: runSnapshotAuditEventType,
      entity_type: "run-snapshot",
      entity_id: "run-1",
      payload_json: serialize(payload),
      payload_checksum: checksum,
      previous_event_checksum: previousEventChecksum,
      event_checksum: eventChecksum,
      created_at: at,
    };
    previousEventChecksum = eventChecksum;
    return row;
  });
}

function reference(id: string, snapshot: Row): JsonValue {
  return runSnapshotRef(id, "run-1", 1, String(snapshot.record_checksum));
}

function verify(events: readonly Row[], snapshots: ReadonlyMap<string, Row>) {
  const walk = startAuditChainWalk(workspaceId);
  for (const event of events) {
    const target = walk.event(event);
    if (target !== undefined) walk.snapshot(target, snapshots.get(target.snapshotId));
  }
  const { ok, problems } = walk.result();
  return { ok, codes: problems.map((problem) => problem.code) };
}

describe("audit chain verification", () => {
  const first = snapshotRow(1);
  const second = snapshotRow(2);
  const snapshots = new Map([
    ["snapshot-1", first],
    ["snapshot-2", second],
  ]);
  const events = eventRows([reference("snapshot-1", first), reference("snapshot-2", second)]);

  it("accepts references to snapshots and legacy events that hold the whole snapshot", () => {
    const legacy = { id: "snapshot-1", payload: { index: 1 }, checksum: first.record_checksum };
    const mixed = eventRows([
      reference("snapshot-1", first),
      legacy as JsonValue,
      reference("snapshot-2", second),
    ]);

    expect(verify(mixed, snapshots)).toEqual({ ok: true, codes: [] });
  });

  it("reports a changed snapshot, also when its own checksum was rewritten", () => {
    const payload_json = '{"index":99}';
    for (const changed of [
      { ...first, payload_json },
      { ...first, payload_json, record_checksum: "0".repeat(64) },
    ]) {
      expect(verify(events, new Map([...snapshots, ["snapshot-1", changed]]))).toEqual({
        ok: false,
        codes: ["snapshot-checksum"],
      });
    }
  });

  it("reports a deleted snapshot", () => {
    expect(verify(events, new Map([["snapshot-2", second]]))).toEqual({
      ok: false,
      codes: ["snapshot-missing"],
    });
  });

  it("reports a changed event and a changed event field", () => {
    const [head, tail] = events as [Row, Row];
    expect(
      verify([{ ...head, payload_json: '{"kind":"changed"}' }, tail], snapshots).codes,
    ).toContain("payload-checksum");
    expect(verify([{ ...head, entity_id: "run-2" }, tail], snapshots).codes).toEqual([
      "event-checksum",
    ]);
  });

  it("reports a removed event through the chain link", () => {
    const three = eventRows([
      reference("snapshot-1", first),
      reference("snapshot-2", second),
      reference("snapshot-1", first),
    ]);

    expect(verify([three[0], three[2]] as Row[], snapshots)).toEqual({
      ok: false,
      codes: ["chain-link"],
    });
  });
});
