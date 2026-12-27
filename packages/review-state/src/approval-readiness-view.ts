import type { ApprovedArtifactBinding } from "@draft-loop/orchestrator";
import type { ApplicationReadinessStoppingDecision } from "@draft-loop/schemas";
import {
  type ApprovalReadiness,
  type ApprovalReadinessBlocker,
  type ApprovalReadinessCheck,
  approvalReadinessCheckLabels,
} from "@draft-loop/ui/approval-readiness";

type RecordedBlocker = ApplicationReadinessStoppingDecision["blockers"][number];
type Artifact = Pick<ApprovedArtifactBinding, "id" | "version">;

const isNamedCheck = (code: string): code is ApprovalReadinessCheck =>
  Object.hasOwn(approvalReadinessCheckLabels, code);

const isSameArtifact = (left: Artifact, right: Artifact): boolean =>
  left.id === right.id && left.version === right.version;

function blockerView(
  blocker: RecordedBlocker,
  { report }: ApplicationReadinessStoppingDecision,
): ApprovalReadinessBlocker {
  switch (blocker.code) {
    case "unmet-rubric-threshold": {
      const { code, dimension } = blocker;
      const result = report.evaluation.thresholdResults.find(
        (entry) => entry.dimension === dimension,
      );
      return {
        code,
        dimension,
        ...(result === undefined ? {} : { score: result.score, threshold: result.threshold }),
      };
    }
    case "deterministic-error":
      return {
        code: blocker.code,
        ...(isNamedCheck(blocker.checkCode) ? { check: blocker.checkCode } : {}),
      };
    case "report-error":
    case "disputed-dimension":
      return {
        code: blocker.code,
        ...(blocker.dimension === undefined ? {} : { dimension: blocker.dimension }),
      };
    default:
      return { code: blocker.code };
  }
}

/**
 * A run's readiness decision as the review screen shows it: blocker codes, the failed check and
 * the rubric numbers, never the report's text. A decision about another version is left out.
 */
export function approvalReadinessView(
  decision: ApplicationReadinessStoppingDecision | null | undefined,
  artifact: Artifact,
  approvedArtifact: ApprovedArtifactBinding | null | undefined,
): ApprovalReadiness | null {
  if (decision == null || !isSameArtifact(decision.artifact, artifact)) return null;
  const overridden =
    !decision.applicationReady &&
    approvedArtifact != null &&
    isSameArtifact(approvedArtifact, artifact) &&
    approvedArtifact.readinessOverride !== undefined;
  return {
    artifactId: artifact.id,
    artifactVersion: artifact.version,
    applicationReady: decision.applicationReady,
    blockers: decision.blockers.map((blocker) => blockerView(blocker, decision)),
    ...(overridden ? { overridden: true } : {}),
    stopReason: decision.stopReason,
  };
}
