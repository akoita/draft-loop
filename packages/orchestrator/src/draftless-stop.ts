import type { RunSnapshot, RunState } from "./index.js";

/**
 * Whether a run reached a limit before it wrote a draft (#4121). Such a run has nothing to approve
 * and cannot go on, so it rests as budget-exhausted. Engines before #4121 moved it to
 * `awaiting-approval` with no artifact, which only a budget stop could cause.
 */
export function stoppedWithoutDraft(run: Pick<RunSnapshot, "state" | "artifact">): boolean {
  return (
    run.artifact === null && (run.state === "budget-exhausted" || run.state === "awaiting-approval")
  );
}

/** The state to show for a run: an older draftless stop reads as the budget stop it is. */
export function shownRunState(run: Pick<RunSnapshot, "state" | "artifact">): RunState {
  return stoppedWithoutDraft(run) ? "budget-exhausted" : run.state;
}
