import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import {
  type BuildAuthorArtifactOptions,
  buildGroundedAuthorArtifact,
  type GroundedAuthorArtifact,
  invalidAuthorProposalError,
} from "./author-output.js";

/**
 * Build the grounded artifact of an author's answer. `onRejection` observes the original
 * validation error before it becomes a provider error; anything it throws is ignored so it cannot
 * change the rejection. Proposals whose grounding failures are confined to blocks are not
 * rejected: the artifact keeps the grounded blocks and reports how many were left out.
 */
export function groundedAuthorResponse(
  response: ModelResponse<JsonObject>,
  inputs: Omit<BuildAuthorArtifactOptions, "proposal">,
  onRejection?: (validationInputs: BuildAuthorArtifactOptions, error: unknown) => void,
): GroundedAuthorArtifact {
  const validationInputs = { ...inputs, proposal: response.output };
  try {
    return buildGroundedAuthorArtifact(validationInputs);
  } catch (error) {
    try {
      onRejection?.(validationInputs, error);
    } catch {
      // The hook only observes; a failing observer must not alter the rejection.
    }
    throw invalidAuthorProposalError(response, error);
  }
}
