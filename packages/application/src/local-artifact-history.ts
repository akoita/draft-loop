import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import {
  createSnapshotReferenceCache,
  passedOverSnapshot,
  type RunSnapshot,
  resolveSnapshotPayload,
} from "@draft-loop/orchestrator";
import { type DraftArtifact, draftArtifactSchema } from "@draft-loop/schemas";
import type {
  ArtifactHistoryStoragePort,
  HistoryStoragePort,
  JsonValue,
  StoragePort,
} from "@draft-loop/storage";

function canonical(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => [key, canonical(child)]),
  );
}

function checksum(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonical(JSON.parse(JSON.stringify(value)) as JsonValue)))
    .digest("hex");
}

/** Which consistency check refused the history: content-free, so a log may carry it (#3953). */
export type ArtifactHistoryCheck =
  | "workspace"
  | "artifact-shape"
  | "artifact-changed"
  | "snapshot-record"
  | "snapshot-payload"
  | "execution-round"
  | "artifact-cycle"
  | "stored-artifact"
  | "parent-version";

/** The history could not be projected; `check` names the check that refused it. */
export class ArtifactHistoryError extends Error {
  constructor(readonly check: ArtifactHistoryCheck) {
    super("Artifact history is missing or inconsistent; typed history was not projected.");
    this.name = "ArtifactHistoryError";
  }
}

function invalid(check: ArtifactHistoryCheck): never {
  throw new ArtifactHistoryError(check);
}

/** Validate the complete chain before writing, then replay immutable artifacts parent-first. */
/**
 * A run's stored snapshots: the latest of each round, and every snapshot taken as a revision
 * began. A revision snapshot carries the findings of the critique before it, which belong to the
 * round before its own (#3472).
 */
export interface ArtifactHistory {
  readonly rounds: readonly RunSnapshot[];
  readonly revisions: readonly RunSnapshot[];
}

export async function prepareArtifactHistory(
  storage: Pick<HistoryStoragePort, "listRunSnapshots"> &
    ArtifactHistoryStoragePort &
    Pick<StoragePort, "get">,
  workspaceId: string,
  snapshot: RunSnapshot,
): Promise<ArtifactHistory> {
  if (snapshot.workspaceId !== workspaceId) invalid("workspace");
  const artifacts = new Map<string, DraftArtifact>();
  const rounds = new Map<number, RunSnapshot>();
  const revisions: RunSnapshot[] = [];
  const remember = (value: unknown): DraftArtifact => {
    const parsed = draftArtifactSchema.safeParse(value);
    if (!parsed.success) invalid("artifact-shape");
    const artifact = value as DraftArtifact;
    const previous = artifacts.get(artifact.id);
    if (previous !== undefined && !isDeepStrictEqual(previous, artifact))
      invalid("artifact-changed");
    artifacts.set(artifact.id, artifact);
    return artifact;
  };
  // A run that went back to an earlier version keeps the rounds it had already used (#4007).
  const lastRound = Math.max(
    snapshot.round,
    ...snapshot.executionHistory.map(({ round }) => round),
  );
  const references = createSnapshotReferenceCache();
  for (const record of await storage.listRunSnapshots(snapshot.runId)) {
    const { id, sequence, checksum: storedChecksum, ...input } = record;
    if (
      checksum(input) !== storedChecksum ||
      id !== `run-snapshot:${snapshot.runId}:${storedChecksum}` ||
      !Number.isSafeInteger(sequence) ||
      record.workspaceId !== workspaceId ||
      record.runId !== snapshot.runId ||
      record.contextSnapshotId !== snapshot.contextSnapshotId
    )
      invalid("snapshot-record");
    const historical = await resolveSnapshotPayload(storage, record.payload, references);
    if (
      historical.workspaceId !== workspaceId ||
      historical.runId !== snapshot.runId ||
      historical.contextSnapshotId !== snapshot.contextSnapshotId ||
      historical.round !== record.round ||
      historical.artifact?.id !== (record.artifactId ?? undefined) ||
      !Array.isArray(historical.executionHistory)
    )
      invalid("snapshot-payload");
    if (historical.artifact !== null) remember(historical.artifact);
    if (historical.round <= lastRound) rounds.set(historical.round, historical);
    if (historical.state === "revising") revisions.push(historical);
  }
  const passedOver = passedOverSnapshot(snapshot);
  if (passedOver !== null) rounds.set(passedOver.round, passedOver);
  rounds.set(snapshot.round, snapshot);
  for (const execution of snapshot.executionHistory) {
    if (!rounds.has(execution.round)) invalid("execution-round");
  }
  await saveChain(snapshot.artifact);
  if (passedOver !== null) await saveChain(passedOver.artifact);
  return {
    rounds: [...rounds.values()].sort((left, right) => left.round - right.round),
    revisions,
  };

  /** Validates one version's whole chain, then saves it parent-first. */
  async function saveChain(tip: DraftArtifact | null): Promise<void> {
    const chain: DraftArtifact[] = [];
    const visited = new Set<string>();
    let artifact = tip === null ? null : remember(tip);
    while (artifact !== null) {
      if (visited.has(artifact.id)) invalid("artifact-cycle");
      visited.add(artifact.id);
      const stored = await storage.getArtifactVersion(artifact.id);
      if (
        stored !== undefined &&
        (stored.workspaceId !== workspaceId ||
          stored.version !== artifact.version ||
          stored.parentVersionId !== artifact.parentVersionId ||
          stored.createdAt !== artifact.createdAt ||
          stored.checksum !== checksum(artifact) ||
          !isDeepStrictEqual(stored.payload, artifact))
      )
        invalid("stored-artifact");
      chain.push(artifact);
      if (artifact.parentVersionId === null) break;
      const parent = artifacts.get(artifact.parentVersionId);
      if (parent === undefined || parent.version >= artifact.version) invalid("parent-version");
      artifact = parent;
    }
    for (const item of chain.reverse()) {
      await storage.saveArtifactVersion({
        id: item.id,
        workspaceId,
        version: item.version,
        parentVersionId: item.parentVersionId,
        createdAt: item.createdAt,
        payload: JSON.parse(JSON.stringify(item)) as JsonValue,
      });
    }
  }
}
