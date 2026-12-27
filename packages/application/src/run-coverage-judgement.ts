import type { SemanticRelevanceFloor } from "@draft-loop/embeddings";
import type { CoverageJudgementPlanner } from "@draft-loop/orchestrator";
import { assessRequirementCoverage, coverageJudgementRequestsFrom } from "@draft-loop/validation";

import { openRunEmbedder, type RunEmbedderOptions } from "./run-embedder.js";
import { attachSemanticCoverageCandidates } from "./semantic-coverage-candidates.js";

/*
 * Plans the critic's coverage judgements for a run (#961).
 *
 * Every lexically uncovered requirement is sent to the critic, which judges it against the whole
 * draft inside its existing call (#1208). With an installed local embedding model, the
 * assessments also gain semantic candidates as hints. Without a model, or when the semantic step
 * fails, the requests carry no candidates rather than disappearing, so a requirement met in other
 * words is still found (#1835). The deterministic validation of the
 * critic step passes no explicit gaps, so none are passed here.
 */

export interface RunCoverageJudgementPlannerOptions {
  /** Defaults to the process model root. */
  readonly modelRoot?: string;
  /** Test seam; defaults to the process-shared embedder cache. */
  readonly open?: (options: RunEmbedderOptions) => ReturnType<typeof openRunEmbedder>;
  /** Overrides the embedder's calibrated relevance floor; a test seam. */
  readonly floor?: SemanticRelevanceFloor;
}

export function createRunCoverageJudgementPlanner(
  options: RunCoverageJudgementPlannerOptions = {},
): CoverageJudgementPlanner {
  const open = options.open ?? openRunEmbedder;
  return {
    plan: async ({ artifact, context, signal }) => {
      const baseline = assessRequirementCoverage(context.requirements, artifact);
      const lexical = { assessments: baseline, requests: coverageJudgementRequestsFrom(baseline) };
      const opened = await open(
        options.modelRoot === undefined ? {} : { modelRoot: options.modelRoot },
      );
      if (!opened.ok) return lexical;
      try {
        const candidates = await attachSemanticCoverageCandidates({
          assessments: baseline,
          requirements: context.requirements,
          artifact,
          embedder: opened.embedder,
          ...(options.floor === undefined ? {} : { floor: options.floor }),
          ...(signal === undefined ? {} : { signal }),
        });
        return {
          assessments: candidates.assessments,
          requests: coverageJudgementRequestsFrom(candidates.assessments),
        };
      } catch (error) {
        if (signal?.aborted === true) throw error;
        return lexical;
      }
    },
  };
}
