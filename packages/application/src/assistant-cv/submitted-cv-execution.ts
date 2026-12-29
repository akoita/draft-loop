import { createHash } from "node:crypto";

import type { AgentExecution } from "@draft-loop/orchestrator";
import type { BilledUsage } from "@draft-loop/providers";
import type { DraftArtifact } from "@draft-loop/schemas";

import { timestamp } from "../response-execution.js";

/** How a run names the writer of a CV no model of its own wrote; the assistant's is unknown. */
export const submittedCvWriter = {
  provider: "candidate-assistant",
  modelId: "written-outside-redakloop",
} as const;

/** The record of a first draft the candidate's assistant wrote: what reading its lines cost. */
export function submittedCvExecution(
  artifact: DraftArtifact,
  billed: BilledUsage | undefined,
): AgentExecution<DraftArtifact> {
  const { inputTokens = 0, outputTokens = 0, totalTokens = 0 } = billed?.usage ?? {};
  return {
    output: artifact,
    ...submittedCvWriter,
    providerRequestId: null,
    outputChecksum: createHash("sha256").update(JSON.stringify(artifact), "utf8").digest("hex"),
    inputTokens,
    outputTokens,
    totalTokens,
    estimatedUsd: billed === undefined ? 0 : billed.cost.estimatedUsd,
    completedAt: timestamp(),
  };
}
