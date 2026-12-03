import { findingTitle } from "./finding-title.js";
import type { ReviewClaim, ReviewFinding } from "./model.js";

/**
 * What approving a draft that is not ready sets aside (#3389): the blocking findings that say
 * supported content was left out and that the person rejected or overrode. A rejected finding
 * can be a false alarm, so the approval step shows each one with its decision instead of a count.
 */

/** The critic's codes for content the evidence supports and the CV leaves out. */
const leftOutFindingCodes: ReadonlySet<string> = new Set([
  "coverage-omitted-accomplishment",
  "editorial-missing-evidence",
]);

export interface SetAsideFinding {
  readonly id: string;
  /** The finding in plain words, as the review queue titles it. */
  readonly title: string;
  readonly decision: "rejected" | "overridden";
  /** The reason recorded with the decision; null when none was. */
  readonly reason: string | null;
  /** Where the linked claim's evidence sits; empty when the finding links no claim. */
  readonly evidence: readonly { readonly sourcePath: string; readonly locator: string }[];
}

export interface ApprovalSetAside {
  readonly findings: readonly SetAsideFinding[];
  /** Other blocking findings that are rejected, overridden or still open, not listed here. */
  readonly otherBlockingCount: number;
}

function isSetAside(
  finding: ReviewFinding,
): finding is ReviewFinding & { readonly decision: "rejected" | "overridden" } {
  return finding.decision === "rejected" || finding.decision === "overridden";
}

/**
 * The summary the approval step shows, or null when the run is ready or no "left out" blocking
 * finding was set aside: approval then goes ahead as it always did.
 */
export function approvalSetAside(
  readiness: { readonly applicationReady: boolean } | null | undefined,
  findings: readonly ReviewFinding[],
  claims: readonly ReviewClaim[],
): ApprovalSetAside | null {
  if (readiness?.applicationReady !== false) return null;
  const blocking = findings.filter((finding) => finding.severity === "error");
  const listed: SetAsideFinding[] = [];
  for (const finding of blocking) {
    if (!leftOutFindingCodes.has(finding.code) || !isSetAside(finding)) continue;
    const claim = claims.find(({ id }) => id === finding.claimId);
    const reason = finding.rationale?.trim() ?? "";
    listed.push({
      id: finding.id,
      title: findingTitle(finding),
      decision: finding.decision,
      reason: reason === "" ? null : reason,
      evidence: (claim?.evidence ?? []).map(({ sourcePath, locator }) => ({ sourcePath, locator })),
    });
  }
  if (listed.length === 0) return null;
  return { findings: listed, otherBlockingCount: blocking.length - listed.length };
}
