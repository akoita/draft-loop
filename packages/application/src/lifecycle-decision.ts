import type { ContextSnapshot } from "@draft-loop/domain";
import {
  activeCandidateDirection,
  type OrchestrationEngine,
  type RunSnapshot,
  roundBefore,
} from "@draft-loop/orchestrator";
import type {
  ArtifactHistoryStoragePort,
  HistoryStoragePort,
  RunHistoryStorage,
} from "@draft-loop/storage";

import type { LifecycleAction } from "./index.js";
import { contextForRun, requireRun } from "./local-history-records.js";
import { timestamp } from "./response-execution.js";

/**
 * A run shows it awaits approval a moment before its round and draft are saved to its history.
 * An approval or revision asked in that moment would change the run and then fail to record its
 * decision, leaving the run changed but unqueued; it is refused first, and the caller retries.
 */
export class RunHistoryNotReadyError extends Error {
  constructor(runId: string) {
    super(`Run ${runId} is still being saved; retry in a moment.`);
    this.name = "RunHistoryNotReadyError";
  }
}

/** The actions whose decision record points at the run's current round and draft. */
const decidedOnSavedRound: ReadonlySet<LifecycleAction> = new Set(["approve", "revision"]);

/**
 * How long after a run changes its history may still be on its way. Past it, a missing round is
 * not waited for, so a run saved before typed history existed can still be approved.
 */
export const historySaveWindowMs = 30_000;

/**
 * Throws `RunHistoryNotReadyError` when an approval or revision would record its decision against
 * a round or draft that is not saved yet. Other actions record nothing that must exist first.
 */
export async function assertLifecycleHistoryReady(
  storage: Pick<HistoryStoragePort, "getRound"> &
    Pick<ArtifactHistoryStoragePort, "getArtifactVersion">,
  action: LifecycleAction,
  snapshot: RunSnapshot,
  now: number = Date.now(),
): Promise<void> {
  if (!decidedOnSavedRound.has(action) || snapshot.state !== "awaiting-approval") return;
  if (now - Date.parse(snapshot.updatedAt) > historySaveWindowMs) return;
  const round = await storage.getRound(`${snapshot.runId}:round:${snapshot.round}`);
  const artifactId = snapshot.artifact?.id;
  const artifact = artifactId === undefined ? true : await storage.getArtifactVersion(artifactId);
  if (round === undefined || artifact === undefined) {
    throw new RunHistoryNotReadyError(snapshot.runId);
  }
}

/** The run's context for a lifecycle command, once its history can take the command's decision. */
export async function runContext(
  storage: RunHistoryStorage,
  action: LifecycleAction,
  runId: string,
): Promise<ContextSnapshot> {
  await assertLifecycleHistoryReady(storage, action, await requireRun(storage, runId));
  return contextForRun(storage, runId);
}

/** Options a lifecycle command passes through to the run engine. */
export interface LifecycleOptions {
  /** Reason for approving past failing final CV checks; approval only. */
  readonly readinessOverrideRationale?: string;
  /** Revision only: the candidate's short direction for the author of the next round. */
  readonly candidateDirection?: string;
  /** Revision only: one round past the run's limits, under the reservation that pays for it. */
  readonly extraRound?: { readonly reservationId: string };
}

/** Runs one lifecycle command other than approval, which also applies the review's edits. */
export function engineLifecycleAction(
  engine: OrchestrationEngine,
  action: Exclude<LifecycleAction, "approve">,
  runId: string,
  options: LifecycleOptions,
): Promise<RunSnapshot> {
  switch (action) {
    case "pause":
      return engine.pause(runId);
    case "stop":
      return engine.stop(runId);
    case "revision":
      return engine.requestRevision(runId, options);
    case "recover-review":
      return engine.recoverToReview(runId);
    case "recover-round-budget":
      return engine.recoverRoundBudget(runId);
    case "return-to-checked":
      return engine.returnToCheckedVersion(runId);
    case "set-aside":
      return engine.setAside(runId, true);
    case "take-back":
      return engine.setAside(runId, false);
  }
}

/**
 * The newest saved round at or before `round`, or null when the run has none yet.
 *
 * A round reaches history when its first step is saved. A run whose next round was asked for but
 * never started, because its job was lost or no worker took it yet, has no row for that round, and
 * a decision pointing at it could not be saved: the run was stopped, and the stop then answered
 * that the run was still being saved, for as long as the round stayed missing.
 */
export async function newestSavedRoundId(
  storage: Pick<HistoryStoragePort, "getRound">,
  runId: string,
  round: number,
): Promise<string | null> {
  for (let candidate = round; candidate >= 1; candidate -= 1) {
    const id = `${runId}:round:${candidate}`;
    if ((await storage.getRound(id)) !== undefined) return id;
  }
  return null;
}

/** Record one explicit lifecycle command as a decision in run history. */
export async function saveLifecycleDecision(
  storage: Pick<HistoryStoragePort, "saveDecision" | "getRound">,
  workspaceId: string,
  action: LifecycleAction,
  snapshot: RunSnapshot,
): Promise<void> {
  const record = lifecycleDecisionRecord(action, snapshot);
  const { runId } = snapshot;
  await storage.saveDecision({
    id: `decision-${runId}-${action}-${snapshot.round}-${Date.now()}`,
    workspaceId,
    runId,
    roundId: await newestSavedRoundId(
      storage,
      runId,
      action === "revision" ? roundBefore(snapshot) : snapshot.round,
    ),
    artifactId: snapshot.artifact?.id ?? null,
    type: action === "approve" ? "approve" : "reject-finding",
    rationale: record.rationale,
    actor: "user:cli",
    createdAt: timestamp(),
    payload: record.payload,
  });
}

/** The audit rationale and payload recorded for one explicit lifecycle command. */
export function lifecycleDecisionRecord(
  action: LifecycleAction,
  snapshot: RunSnapshot,
): {
  readonly rationale: string;
  readonly payload: Readonly<Record<string, string | number | boolean>>;
} {
  const direction = action === "revision" ? activeCandidateDirection(snapshot) : undefined;
  const override = action === "approve" ? snapshot.approvedArtifact?.readinessOverride : undefined;
  const rationale =
    override !== undefined
      ? `Approved past failing final CV checks (${override.blockers.join(", ")}): ${override.rationale}`
      : action === "approve"
        ? "Approved through the explicit CLI approval command."
        : action === "revision"
          ? direction === undefined
            ? "Revision requested through the explicit CLI command."
            : "Revision requested with the candidate's directions for the author."
          : action === "recover-review"
            ? "Returned to review after a provider failure."
            : action === "recover-round-budget"
              ? "Returned to the last fully reviewed round after an exhausted round limit."
              : action === "return-to-checked"
                ? "Returned to the last checked version: the newer one was never critiqued."
                : action === "set-aside"
                  ? "Left the run as it is."
                  : action === "take-back"
                    ? "Took back leaving the run as it is."
                    : `${action} requested through the CLI command.`;
  return {
    rationale,
    payload: {
      action,
      source: "cli",
      ...(override === undefined ? {} : { readinessOverride: true }),
      // The candidate's own instruction for the next round: recorded as a decision, not evidence.
      ...(direction === undefined
        ? {}
        : { candidateDirection: direction.text, candidateDirectionRound: direction.round }),
    },
  };
}
