import { useEffect, useRef } from "react";

import type { OpportunityLatestBrief, OpportunityRecordResult } from "./bridge.js";
import type { BriefOperations } from "./opportunity-brief-review-model.js";

/**
 * On the simple path (#3600) Redakloop accepts the requirements it read from the job ad, so the
 * person is not stopped by a review step. It accepts only a finished draft that holds
 * requirements; a brief with an open problem stays for the person to look at.
 */
export function briefReadyToAccept(latest: OpportunityLatestBrief | null | undefined): boolean {
  return (
    latest !== null &&
    latest !== undefined &&
    latest.status === "draft" &&
    latest.requirementCount > 0 &&
    latest.extraction === undefined
  );
}

/** True when the saved brief has no open problem the person should see before it is used. */
export function briefHasNoOpenProblem(record: OpportunityRecordResult): boolean {
  return !record.issues.some((issue) => issue.status === "open" && issue.severity === "error");
}

/**
 * Accepts the latest draft brief once, when Redakloop decides for the person. A failure, a
 * conflict or an open problem leaves the draft for the person's own review, as before.
 */
export async function acceptBriefForPerson(
  operations: Pick<BriefOperations, "getOpportunity" | "reviewOpportunity">,
  latest: OpportunityLatestBrief,
): Promise<boolean> {
  try {
    const record = await operations.getOpportunity(latest.briefId, latest.version);
    if (record.status !== "draft" || !briefHasNoOpenProblem(record)) return false;
    await operations.reviewOpportunity(record.briefId, record.version);
    return true;
  } catch {
    return false;
  }
}

/** Runs `acceptBriefForPerson` once per brief version while `enabled`. */
export function useAutoAcceptBrief(
  latest: OpportunityLatestBrief | null | undefined,
  operations: Pick<BriefOperations, "getOpportunity" | "reviewOpportunity"> | undefined,
  enabled: boolean,
  onAccepted: () => void,
): void {
  const tried = useRef<string | null>(null);
  const operationsRef = useRef(operations);
  operationsRef.current = operations;
  const acceptedRef = useRef(onAccepted);
  acceptedRef.current = onAccepted;
  const key =
    enabled && briefReadyToAccept(latest) && latest != null
      ? `${latest.briefId}:${latest.version}`
      : null;
  useEffect(() => {
    const current = operationsRef.current;
    if (key === null || current === undefined || latest == null) return;
    if (tried.current === key) return;
    tried.current = key;
    void acceptBriefForPerson(current, latest).then((accepted) => {
      if (accepted) acceptedRef.current();
    });
  }, [key, latest]);
}
