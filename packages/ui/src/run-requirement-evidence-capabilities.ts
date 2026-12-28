/**
 * Reading a run's requirement evidence.
 */
import type { RunRequirementEvidenceView } from "./run-requirement-evidence-contract.js";

export interface RunRequirementEvidenceCapabilities {
  /** The run's map; null when the run recorded none. */
  readonly getRunRequirementEvidence: (
    workspaceId: string,
    runId: string,
  ) => Promise<RunRequirementEvidenceView | null>;
}
