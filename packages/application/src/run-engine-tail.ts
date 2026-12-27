import type { ContextSnapshot } from "@draft-loop/domain";
import type { CoverageJudgementPlanner } from "@draft-loop/orchestrator";
import type { RetrievalPort } from "@draft-loop/storage";
import { runRoleFrameLoader } from "./author-role-presence.js";
import type { CandidateKnowledgeSensitivityExclusions } from "./candidate-knowledge-sensitivity-exclusion.js";
import type { EmbeddingModelTier } from "./embedding-model-install.js";
import { readExpiredCertifications } from "./expired-certifications.js";
import {
  openRunCrossEncoder,
  requirementEvidenceRerankEnabled,
} from "./requirement-evidence-rerank.js";
import { type RunRecorders, runRecorders } from "./run-application-plan.js";
import { type RunAuthorInputTotalsSource, runAuthorInputRecorder } from "./run-author-input.js";
import { type RunCallEvidenceModeSource, runCallEvidenceRecorder } from "./run-call-evidence.js";
import { createRunCoverageJudgementPlanner } from "./run-coverage-judgement.js";
import { type RunCvSelectionHookDependencies, runCvSelectionHook } from "./run-cv-selection.js";
import { runFactUsage } from "./run-fact-usage-snapshot.js";
import type { RunOptions } from "./run-model-profiles.js";
import { type RunPhaseTracer, runPhaseTracer } from "./run-phase-spans.js";
import {
  type RequirementEvidenceGradeHook,
  runRequirementEvidenceGradeHook,
} from "./run-requirement-evidence-grade.js";
import { criticEvidenceFromMap, preferredEvidenceFromMap } from "./run-requirement-evidence-map.js";
import { openRunEmbedder, runEmbeddingModelRoot } from "./run-semantic-retrieval.js";

/** The trailing, run-scoped arguments of the engine factory, in its parameter order. */
export type RunEngineTail = readonly [
  userSessionRunners: RunOptions["userSessionRunners"],
  userSessionTimeoutMs: RunOptions["userSessionTimeoutMs"],
  retrieval: RetrievalPort | undefined,
  authorProposalCaptureDirectory: string | undefined,
  localClaudeCategoryCaptureParent: string | undefined,
  withheld: CandidateKnowledgeSensitivityExclusions | undefined,
  coverageJudgement: CoverageJudgementPlanner,
  recorders: RunRecorders,
];

/** Gathers the run-scoped engine arguments that start, begin, and resume pass identically. */
export function runEngineTail(
  options: RunOptions,
  retrieval:
    | (RunAuthorInputTotalsSource &
        RunCallEvidenceModeSource &
        Parameters<typeof runRequirementEvidenceGradeHook>[0] & {
          readonly port: RetrievalPort;
          readonly selectionContext?: Pick<
            ContextSnapshot,
            "id" | "requirements" | "candidateProfileReference"
          >;
          readonly retrievalModelTier?: EmbeddingModelTier;
        })
    | undefined,
  withheld: CandidateKnowledgeSensitivityExclusions | undefined,
  root: string,
  storage: RunCvSelectionHookDependencies["storage"],
  workspaceId: string,
): RunEngineTail {
  const tracer = options.tracer === undefined ? undefined : runPhaseTracer(options.tracer);
  return [
    options.userSessionRunners,
    options.userSessionTimeoutMs,
    retrieval?.port,
    options.authorProposalCaptureDirectory,
    options.localClaudeCategoryCaptureParent,
    withheld,
    timedCoveragePlanner(createRunCoverageJudgementPlanner({ root }), tracer),
    withEvidenceGrade(
      {
        ...runRecorders(
          storage,
          workspaceId,
          runAuthorInputRecorder(storage, workspaceId, retrieval),
          options.applicationPlan,
          tracer,
        ),
        recordCallEvidence: runCallEvidenceRecorder(storage, workspaceId, retrieval),
        expiredCertifications: () => readExpiredCertifications(root),
        ...withSelection(selectionHook(retrieval, storage, workspaceId)),
        ...withRoleFrame(
          runRoleFrameLoader(storage, workspaceId, retrieval?.selectionContext, () =>
            runFactUsage({
              storage,
              root,
              workspaceId,
              contextSnapshotId: retrieval?.selectionContext?.id ?? "",
            }),
          ),
        ),
      },
      runRequirementEvidenceGradeHook(retrieval, storage, workspaceId),
      preferredEvidenceFromMap(retrieval?.requirementEvidenceMap),
      criticEvidenceFromMap(retrieval?.requirementEvidenceMap),
      options.criticFallback,
    ),
  ];
}

/** Finding coverage candidates runs the local model over the draft, so its time is recorded. */
function timedCoveragePlanner(
  planner: CoverageJudgementPlanner,
  tracer: RunPhaseTracer | undefined,
): CoverageJudgementPlanner {
  if (tracer === undefined) return planner;
  return { plan: (input) => tracer.tracePhase("coverage-candidates", () => planner.plan(input)) };
}

/** The run's CV selection step (#3543) when the setting is on and the run pins a profile. */
function selectionHook(
  retrieval: Parameters<typeof runEngineTail>[1],
  storage: RunCvSelectionHookDependencies["storage"],
  workspaceId: string,
) {
  const context = retrieval?.selectionContext;
  if (context?.candidateProfileReference === undefined) return undefined;
  const tier = retrieval?.retrievalModelTier;
  return runCvSelectionHook({
    storage,
    workspaceId,
    context,
    openEmbedder: async () => {
      if (tier === undefined) return { unavailableReason: "no-model" as const };
      const opened = await openRunEmbedder({ tier, modelRoot: runEmbeddingModelRoot() });
      return opened.ok ? { embedder: opened.embedder } : { unavailableReason: "no-model" as const };
    },
    openEncoder: async () =>
      requirementEvidenceRerankEnabled() ? openRunCrossEncoder() : undefined,
  });
}

function withEvidenceGrade(
  recorders: RunRecorders,
  evidenceGrade: RequirementEvidenceGradeHook | undefined,
  preferredEvidence: RunRecorders["preferredEvidence"],
  criticMapEvidence: RunRecorders["criticMapEvidence"],
  criticFallback: RunRecorders["criticFallback"],
): RunRecorders {
  return {
    ...recorders,
    ...(criticFallback === undefined ? {} : { criticFallback }),
    ...(evidenceGrade === undefined ? {} : { evidenceGrade }),
    ...(preferredEvidence === undefined ? {} : { preferredEvidence }),
    ...(criticMapEvidence === undefined ? {} : { criticMapEvidence }),
  };
}

const withRoleFrame = (roleFrame: RunRecorders["roleFrame"]) =>
  roleFrame === undefined ? {} : { roleFrame };

const withSelection = (cvSelection: RunRecorders["cvSelection"]) =>
  cvSelection === undefined ? {} : { cvSelection };
