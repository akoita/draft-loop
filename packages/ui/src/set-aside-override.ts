import { t } from "@lingui/core/macro";
import type { ApprovalReadiness, ApprovalReadinessBlockerCode } from "./approval-readiness.js";
import type { ApprovalSetAside } from "./approval-set-aside-model.js";

/**
 * The final checks that only repeat the critic's blocking findings: the finding itself, and the
 * readiness dimension it leaves disputed. Every other check judges the draft on its own.
 */
const findingEchoBlockers: ReadonlySet<ApprovalReadinessBlockerCode> = new Set([
  "report-error",
  "disputed-dimension",
]);

/** The reason recorded for a finding set aside without one. */
export const SET_ASIDE_RATIONALE = () => t`Finding set aside in review`;

/** The footer's line once the set-aside findings are the only failing checks. */
export const SET_ASIDE_SETTLED_BLOCKER = (draftEdited: boolean) =>
  draftEdited
    ? t`Ready to approve: approving checks your edits again`
    : t`Ready to approve: the final checks fail only on findings you set aside`;

/** The longest readiness override reason the approve action carries. */
const MAXIMUM_OVERRIDE_RATIONALE_LENGTH = 500;

/**
 * The readiness override Approve records on its own (#3762). A blocking "left out" finding blocks
 * twice: as a finding, and as the final checks that repeat it. Once the person has rejected or
 * overridden every blocking finding, all of them "left out" findings, and no other final check
 * fails, those decisions are the override: the approval step lists them (#3389) and asks for no
 * second reason. Null when another check fails, another blocking finding exists, or nothing blocks.
 */
export function setAsideReadinessOverride(
  readiness: Pick<ApprovalReadiness, "applicationReady" | "blockers"> | null | undefined,
  setAside: ApprovalSetAside | null,
): string | null {
  if (readiness === null || readiness === undefined || readiness.applicationReady) return null;
  if (setAside === null || setAside.otherBlockingCount > 0) return null;
  if (
    readiness.blockers.length === 0 ||
    !readiness.blockers.every((blocker) => findingEchoBlockers.has(blocker.code))
  ) {
    return null;
  }
  const reasons = [
    ...new Set(setAside.findings.map((finding) => finding.reason ?? SET_ASIDE_RATIONALE())),
  ].join("; ");
  const count = setAside.findings.length;
  const rationale = count === 1 ? reasons : t`${count} findings set aside in review: ${reasons}`;
  return rationale.length <= MAXIMUM_OVERRIDE_RATIONALE_LENGTH
    ? rationale
    : `${rationale.slice(0, MAXIMUM_OVERRIDE_RATIONALE_LENGTH - 1)}…`;
}
