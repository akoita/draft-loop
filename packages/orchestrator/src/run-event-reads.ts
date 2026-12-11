/** The audit event type that carries one orchestration event of a run. */
export const runEventAuditType = "orchestration.event";

interface RunEventRecord {
  readonly eventType: string;
  readonly entityId: string;
}

/** Identifies one entity's events of one type inside a workspace's audit trail. */
interface EntityAuditEventQuery {
  readonly workspaceId: string;
  readonly eventType: string;
  readonly entityType: string;
  readonly entityId: string;
}

/** The storage reads a run's event list can use. */
export interface RunEventAuditStorage<Record extends RunEventRecord> {
  readonly listAuditEvents: (workspaceId: string) => Promise<readonly Record[]>;
  readonly auditEvents?: {
    readonly listEntityAuditEvents?: (query: EntityAuditEventQuery) => Promise<readonly Record[]>;
  };
}

/**
 * The audit records of one run's orchestration events, in chain order.
 *
 * A workspace's trail holds every run's events and snapshots, so reading it whole to find one
 * run's events costs more with each run the workspace has had. The engine reads this list before
 * every event it appends, so a storage that can read one entity's events is asked for those alone;
 * the whole trail is the fallback for a storage that cannot.
 */
export async function runEventAuditRecords<Record extends RunEventRecord>(
  storage: RunEventAuditStorage<Record>,
  workspaceId: string,
  runId: string,
): Promise<readonly Record[]> {
  const reads = storage.auditEvents;
  if (reads?.listEntityAuditEvents !== undefined) {
    return reads.listEntityAuditEvents({
      workspaceId,
      eventType: runEventAuditType,
      entityType: "run",
      entityId: runId,
    });
  }
  return (await storage.listAuditEvents(workspaceId)).filter(
    (event) => event.eventType === runEventAuditType && event.entityId === runId,
  );
}
