import { useEffect, useRef } from "react";

import type { ReviewAction, ReviewScreenState } from "./model.js";
import { simplePathExport } from "./simple-path.js";

/** The export the simple path sends once the person approves: Modern, as a PDF. */
export const simplePathExportAction: ReviewAction = {
  type: "export",
  format: simplePathExport.format,
};

/**
 * Whether this state is the moment the person's own approval just landed on a run still waiting
 * for its download: approved, not exported, and seen pending on this screen before.
 */
export function approvalJustLanded(
  state: Pick<ReviewScreenState, "runId" | "state" | "approval">,
  seenPendingRunId: string | null,
): boolean {
  return (
    seenPendingRunId === state.runId && state.approval === "approved" && state.state === "approved"
  );
}

/**
 * On the simple path (#3603) Approve also downloads the CV: once the person approves a run on this
 * screen, the Modern PDF is exported once. Opening a run approved earlier exports nothing.
 */
export function useDownloadAfterApproval(
  state: Pick<ReviewScreenState, "runId" | "state" | "approval">,
  enabled: boolean,
  dispatch: (action: ReviewAction) => void,
): void {
  const seenPending = useRef<string | null>(null);
  const exported = useRef<string | null>(null);
  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;
  useEffect(() => {
    if (state.approval === "pending") {
      seenPending.current = state.runId;
      return;
    }
    if (!enabled || exported.current === state.runId) return;
    if (!approvalJustLanded(state, seenPending.current)) return;
    exported.current = state.runId;
    dispatchRef.current(simplePathExportAction);
  }, [state, enabled]);
}
