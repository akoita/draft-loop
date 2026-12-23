import { passedOverSnapshot, type RunSnapshot, roundBefore } from "@draft-loop/orchestrator";
import type { JsonObject } from "@draft-loop/providers";
import type {
  ArtifactHistoryStoragePort,
  HistoryStoragePort,
  StoragePort,
} from "@draft-loop/storage";

import type { WorkspaceConfig } from "./local.js";
import { prepareArtifactHistory } from "./local-artifact-history.js";

function asJsonObject(value: unknown): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject;
}

export { saveRunHistory } from "./run-history-save.js";
/**
 * The saved round a review decision belongs to. A round's row is written once its draft exists,
 * so while the author revises, the snapshot's round has no row yet and the findings being decided
 * came from the latest saved round.
 */
export async function decisionRoundId(
  storage: Pick<HistoryStoragePort, "getRound" | "listRounds">,
  snapshot: Pick<RunSnapshot, "runId" | "round">,
): Promise<string | null> {
  const current = `${snapshot.runId}:round:${snapshot.round}`;
  if ((await storage.getRound(current)) !== undefined) return current;
  const saved = (await storage.listRounds(snapshot.runId)).filter(
    (round) => round.number <= snapshot.round,
  );
  return saved.at(-1)?.id ?? null;
}

export async function saveTypedHistory(
  storage: HistoryStoragePort & ArtifactHistoryStoragePort & Pick<StoragePort, "get">,
  config: Pick<WorkspaceConfig, "id">,
  snapshot: RunSnapshot,
): Promise<void> {
  const { rounds: history, revisions } = await prepareArtifactHistory(storage, config.id, snapshot);
  if ((await storage.getRun(snapshot.runId)) === undefined) {
    await storage.saveRun({
      id: snapshot.runId,
      workspaceId: config.id,
      contextSnapshotId: snapshot.contextSnapshotId,
      state: snapshot.state,
      round: snapshot.round,
      currentStep: snapshot.currentStep,
      budget: asJsonObject(snapshot.budget),
      artifactId: snapshot.artifact?.id ?? null,
      approval: snapshot.approval,
      totalCostUsd: snapshot.totalCostUsd,
      startedAt: snapshot.startedAt,
      updatedAt: snapshot.updatedAt,
      lastError: snapshot.lastError === null ? null : asJsonObject(snapshot.lastError),
      payload: { executionCount: snapshot.executionHistory.length },
    });
  }
  for (const roundSnapshot of history) {
    const roundId = `${roundSnapshot.runId}:round:${roundSnapshot.round}`;
    if ((await storage.getRound(roundId)) === undefined) {
      await storage.saveRound({
        id: roundId,
        workspaceId: config.id,
        runId: roundSnapshot.runId,
        number: roundSnapshot.round,
        state:
          roundSnapshot.state === "drafting" ||
          roundSnapshot.state === "reviewing" ||
          roundSnapshot.state === "revising" ||
          roundSnapshot.state === "budget-exhausted" ||
          roundSnapshot.state === "provider-error" ||
          roundSnapshot.state === "paused" ||
          roundSnapshot.state === "stopped" ||
          roundSnapshot.state === "awaiting-approval"
            ? roundSnapshot.state
            : "awaiting-approval",
        startedAt: roundSnapshot.startedAt,
        completedAt: roundSnapshot.updatedAt,
        evaluation:
          roundSnapshot.latestEvaluation === null
            ? null
            : asJsonObject(roundSnapshot.latestEvaluation),
        payload: { executionCount: roundSnapshot.executionHistory.length },
      });
    }
  }
  for (const executionRecord of snapshot.executionHistory) {
    if ((await storage.getExecution(executionRecord.id)) !== undefined) continue;
    await storage.saveExecution({
      id: executionRecord.id,
      workspaceId: config.id,
      runId: snapshot.runId,
      roundId: `${snapshot.runId}:round:${executionRecord.round}`,
      contextSnapshotId: executionRecord.contextSnapshotId,
      artifactId: snapshot.artifact?.id ?? null,
      attempt: Number(executionRecord.id.split(":attempt:")[1] ?? 1),
      step: executionRecord.step,
      status: executionRecord.status,
      provider: executionRecord.provider,
      modelId: executionRecord.modelId,
      providerRequestId: executionRecord.providerRequestId,
      outputChecksum: executionRecord.outputChecksum ?? null,
      inputTokens: executionRecord.inputTokens,
      outputTokens: executionRecord.outputTokens,
      totalTokens: executionRecord.totalTokens,
      estimatedUsd: executionRecord.estimatedUsd,
      startedAt: snapshot.startedAt,
      completedAt: executionRecord.completedAt,
      errorCode: executionRecord.errorCode ?? null,
      output: executionRecord.output === undefined ? null : asJsonObject(executionRecord.output),
      payload: {
        source: "phase-zero-cli",
        ...(executionRecord.cachedInputTokens === undefined
          ? {}
          : { cachedInputTokens: executionRecord.cachedInputTokens }),
        ...(executionRecord.cacheWriteInputTokens === undefined
          ? {}
          : { cacheWriteInputTokens: executionRecord.cacheWriteInputTokens }),
        ...(executionRecord.retrievedEvidence === undefined
          ? {}
          : { retrievedEvidence: executionRecord.retrievedEvidence.map((ref) => ({ ...ref })) }),
        ...(executionRecord.route === undefined ? {} : { route: executionRecord.route }),
        ...(executionRecord.routeFallback === undefined
          ? {}
          : { routeFallback: { ...executionRecord.routeFallback } }),
        ...(executionRecord.criticFallback === undefined
          ? {}
          : { criticFallback: { ...executionRecord.criticFallback } }),
        ...(executionRecord.refusalFallback === undefined
          ? {}
          : { refusalFallback: { ...executionRecord.refusalFallback } }),
      },
    });
  }
  // Every round's findings, not only the last one's: an autopilot run critiques and revises
  // several rounds inside one engine call, and only the final snapshot reaches this point. The
  // findings of an earlier critique ride on the snapshot taken as its revision began (#3472).
  // A round already saved when the run stopped for review keeps its findings as they were.
  const saved = new Set((await storage.listFindings(snapshot.runId)).map(({ roundId }) => roundId));
  for (const revision of revisions) {
    const round = roundBefore(revision);
    if (round < 1 || saved.has(`${snapshot.runId}:round:${round}`)) continue;
    await saveRoundFindings(storage, config, revision, round);
  }
  // A review that kept an earlier version still records what its last round found (#4007).
  const passedOver = passedOverSnapshot(snapshot);
  if (passedOver !== null) await saveRoundFindings(storage, config, passedOver, passedOver.round);
  // Until the round's own critique completes, the snapshot still carries the round before's
  // findings: saved then, a failed or pending revision left them under this round beside its own.
  if (roundCritiqued(snapshot)) await saveRoundFindings(storage, config, snapshot, snapshot.round);
}

/** Whether the snapshot's findings come from its current round's critique. */
export function roundCritiqued(snapshot: Pick<RunSnapshot, "round" | "executionHistory">): boolean {
  return snapshot.executionHistory.some(
    ({ round, step, status }) =>
      round === snapshot.round && step === "critic" && status === "completed",
  );
}

/** Save one round's critique findings once each, under the round they were raised in. */
async function saveRoundFindings(
  storage: HistoryStoragePort,
  config: Pick<WorkspaceConfig, "id">,
  snapshot: RunSnapshot,
  round: number,
): Promise<void> {
  const roundId = `${snapshot.runId}:round:${round}`;
  if ((await storage.getRound(roundId)) === undefined) return;
  for (const [findingIndex, finding] of snapshot.findings.entries()) {
    const findingId = `${snapshot.runId}:round:${round}:finding:${findingIndex}:${finding.code}`;
    if ((await storage.getFinding(findingId)) !== undefined) continue;
    await storage.saveFinding({
      id: findingId,
      workspaceId: config.id,
      runId: snapshot.runId,
      roundId,
      executionId: null,
      artifactId: snapshot.artifact?.id ?? null,
      code: finding.code,
      category: finding.category ?? "quality",
      severity: finding.severity,
      message: finding.message,
      claimId: finding.claimId ?? null,
      sectionId: finding.sectionId ?? null,
      requirementId: finding.requirementId ?? null,
      createdAt: snapshot.updatedAt,
      payload: { source: "phase-zero-cli" },
    });
  }
}
