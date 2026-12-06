import type { RunSnapshot } from "@draft-loop/orchestrator";
import type {
  WorkspaceActivityKind,
  WorkspaceActivityStore,
} from "@draft-loop/storage/workspace-activity";

import { reachedApproval } from "./approval-email.js";

type RunView = Pick<RunSnapshot, "state" | "lastError">;

/**
 * What a run job's move tells an open web tab (#3559): the run now waits for the person, ended on
 * its budget, or stopped on an error that will not recover on its own. Nothing for a move the
 * person cannot act on, such as a step that advanced or an error the run retries itself.
 */
export function runActivityKind(
  run: RunView | undefined,
  before: RunView | undefined,
): WorkspaceActivityKind | undefined {
  if (run === undefined) return undefined;
  if (reachedApproval(run, before)) return "run_awaiting_approval";
  if (run.state === "budget-exhausted" && before?.state !== "budget-exhausted") {
    return "run_stopped";
  }
  const error = run.lastError;
  if (error !== null && error !== undefined && !error.retryable) {
    const earlier = before?.lastError;
    if (earlier === null || earlier === undefined || earlier.code !== error.code)
      return "run_failed";
  }
  return undefined;
}

/**
 * Records the job's move in the workspace's activity, beside the job: a failure is reported and
 * never reaches the run.
 */
export async function recordRunActivity(
  store: Pick<WorkspaceActivityStore, "append">,
  job: { readonly workspaceId: string; readonly runId: string },
  run: RunView | undefined,
  before: RunView | undefined,
  onError: (error: unknown) => void,
): Promise<void> {
  const kind = runActivityKind(run, before);
  if (kind === undefined) return;
  try {
    await store.append({
      workspaceId: job.workspaceId,
      kind,
      actor: { kind: "service" },
      runId: job.runId,
      applicationId: null,
    });
  } catch (error) {
    onError(error);
  }
}
