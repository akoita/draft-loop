import { randomUUID } from "node:crypto";
import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AuditTrailStoragePort } from "@draft-loop/storage";
import { z } from "zod";

/**
 * Which evidence one model call of a run was sent, recorded in run history as a
 * `run.call-evidence` audit event (#3386). References only, never evidence text: each item is named
 * by its id under the pinned source version it comes from, so a later reading can measure what a
 * call could have used. A profile fact's id is derived from its profile id, profile version and
 * fact id, and it sits under the source version its quote cites.
 */
export const runCallEvidenceEventType = "run.call-evidence";

/** The model calls that receive the run's evidence. */
export const runCallEvidenceCalls = ["plan", "writer", "critic"] as const;
export type RunCallEvidenceCall = (typeof runCallEvidenceCalls)[number];

/** One pinned source version and what the call was sent from it. */
export type RunCallEvidenceSource =
  | {
      readonly sourceId: string;
      /** The checksum that identifies the pinned source version. */
      readonly version: string;
      /** The ids of the chunks and profile facts sent from this version, in the order sent. */
      readonly itemIds: readonly string[];
    }
  | {
      readonly sourceId: string;
      readonly version: string;
      /** The call was sent every eligible chunk of this version, so the ids are not listed. */
      readonly whole: true;
      readonly itemCount: number;
    };

export interface RunCallEvidence {
  readonly call: RunCallEvidenceCall;
  /** Which model made the call: the plan step has calls by both. */
  readonly role: "author" | "critic";
  /** The drafting round; absent on the plan step, which runs before the first round. */
  readonly round?: number;
  /** Distinct items sent, across every source. */
  readonly itemCount: number;
  readonly sources: readonly RunCallEvidenceSource[];
}

/** What a call site reports: the call and the evidence it sent. */
export interface CallEvidenceRecord {
  readonly runId: string;
  readonly call: RunCallEvidenceCall;
  readonly role: "author" | "critic";
  readonly round?: number;
  readonly retrievedEvidence: readonly Pick<ScoredEvidenceChunk, "id" | "sourceId" | "checksum">[];
}

/** Records one call's evidence references; a failure is the caller's to drop. */
export type RecordCallEvidence = (input: CallEvidenceRecord) => Promise<void>;

/** Group a call's evidence by pinned source version, deduplicating items by id. */
export function summarizeCallEvidence(
  input: Omit<CallEvidenceRecord, "runId">,
  wholeSources: boolean,
): RunCallEvidence {
  const groups = new Map<string, { sourceId: string; version: string; itemIds: string[] }>();
  const seen = new Set<string>();
  for (const { id, sourceId, checksum } of input.retrievedEvidence) {
    if (seen.has(id)) continue;
    seen.add(id);
    const key = JSON.stringify([sourceId, checksum]);
    const group = groups.get(key) ?? { sourceId, version: checksum, itemIds: [] };
    group.itemIds.push(id);
    groups.set(key, group);
  }
  return {
    call: input.call,
    role: input.role,
    ...(input.round === undefined ? {} : { round: input.round }),
    itemCount: seen.size,
    sources: [...groups.values()].map(({ sourceId, version, itemIds }) =>
      wholeSources
        ? { sourceId, version, whole: true as const, itemCount: itemIds.length }
        : { sourceId, version, itemIds },
    ),
  };
}

/** Append the `run.call-evidence` audit event; a retried call appends another. */
export async function recordRunCallEvidence(
  storage: Pick<AuditTrailStoragePort, "appendAuditEvent">,
  request: {
    readonly workspaceId: string;
    readonly runId: string;
    readonly summary: RunCallEvidence;
  },
): Promise<void> {
  await storage.appendAuditEvent({
    id: `call-evidence:${request.runId}:${randomUUID()}`,
    workspaceId: request.workspaceId,
    eventType: runCallEvidenceEventType,
    entityType: "run",
    entityId: request.runId,
    payload: JSON.parse(JSON.stringify(request.summary)),
    createdAt: new Date().toISOString(),
  });
}

const count = z.number().int().nonnegative();
const sourceSchema = z.union([
  z.strictObject({ sourceId: z.string(), version: z.string(), itemIds: z.array(z.string()) }),
  z.strictObject({
    sourceId: z.string(),
    version: z.string(),
    whole: z.literal(true),
    itemCount: count,
  }),
]);
const runCallEvidencePayloadSchema = z.strictObject({
  call: z.enum(runCallEvidenceCalls),
  role: z.enum(["author", "critic"]),
  round: count.optional(),
  itemCount: count,
  sources: z.array(sourceSchema),
});

/** The parsed payload, or `undefined` when it does not have the recorded shape. */
export function parseRunCallEvidencePayload(payload: unknown): RunCallEvidence | undefined {
  const parsed = runCallEvidencePayloadSchema.safeParse(payload);
  if (!parsed.success) return undefined;
  const { round, ...required } = parsed.data;
  return { ...required, ...(round === undefined ? {} : { round }) };
}

/** The part of a run's candidate retrieval that says whether whole sources are sent. */
export interface RunCallEvidenceModeSource {
  readonly evidenceModeDecision?: () => Promise<{ readonly effectiveMode: string }>;
}

/**
 * The recorder for one run engine. Whether the run sends whole pinned sources is resolved at most
 * once; when it cannot be resolved the event lists every id.
 */
export function runCallEvidenceRecorder(
  storage: Pick<AuditTrailStoragePort, "appendAuditEvent">,
  workspaceId: string,
  source: RunCallEvidenceModeSource | undefined,
): RecordCallEvidence {
  let whole: Promise<boolean> | undefined;
  const wholeSources = () => {
    whole ??= (async () => {
      try {
        return (await source?.evidenceModeDecision?.())?.effectiveMode === "full-source";
      } catch {
        return false;
      }
    })();
    return whole;
  };
  return async ({ runId, ...input }) => {
    const summary = summarizeCallEvidence(input, await wholeSources());
    await recordRunCallEvidence(storage, { workspaceId, runId, summary });
  };
}

/** Report a call's evidence; run history is best-effort, the call matters more than its record. */
export async function reportCallEvidence(
  record: RecordCallEvidence | undefined,
  input: CallEvidenceRecord,
): Promise<void> {
  try {
    await record?.(input);
  } catch {
    // Dropped on purpose: a failed history write never fails a model call.
  }
}
