import type { CriticAgent, CriticRequest } from "@draft-loop/orchestrator";
import type { JsonObject, ModelRequest } from "@draft-loop/providers";
import type { DraftArtifact } from "@draft-loop/schemas";

import { createAuthorEvidenceAliases } from "../author-evidence-aliases.js";
import { guardCallCost } from "../call-cost-guard.js";
import { coverageJudgementInstructions } from "../critic-adjudication.js";
import {
  criticCoverageJudgementParts,
  invalidCritiqueError,
  parseCritique,
  withResolvableFindingTargets,
} from "../critic-critique-contract.js";
import { modelFacingRunEvidence } from "../model-facing-evidence.js";
import type { ProviderCriticAgentDependencies } from "../provider-critic-agent.js";
import { createRequirementAchievementPlan } from "../requirement-achievement-plan.js";
import { responseExecution } from "../response-execution.js";
import { reportCallEvidence } from "../run-call-evidence.js";
import { criticOutputBudget } from "../run-model-profiles.js";
import { printedPages } from "./printed-pages.js";
import {
  type ReviewedLine,
  recruiterReviewJsonSchema,
  recruiterReviewOutputName,
  recruiterReviewPrompt,
  reviewFindings,
} from "./recruiter-review.js";

/*
 * The critic of a run that writes with the loop (#4221). One call answers the same request as the
 * critique and its omission checks, and returns the same findings and coverage verdicts, so the
 * stop rules, the review screen and approval do not know which one read the CV.
 */

/** The members every review of a run repeats: context, passages and the suggestions. */
const stableInputMembers = 3;

/** The CV's lines under short ids, with what a finding on each points at. */
export function reviewedLines({ sections, claims }: DraftArtifact): readonly ReviewedLine[] {
  const claimOf = new Map(claims.map(({ id, blockId }) => [blockId, id]));
  return sections
    .flatMap((section) => section.blocks.map((block) => ({ section, block })))
    .map(({ section, block }, index) => {
      const claimId = claimOf.get(block.id);
      return {
        id: `L${index + 1}`,
        section: section.title,
        type: block.type,
        text: block.text,
        blockId: block.id,
        sectionId: section.id,
        ...(claimId === undefined ? {} : { claimId }),
      };
    });
}

const toJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as JsonObject;

/** The verdicts with the draft's own block ids in place of the short ones. */
function withBlockIds(output: JsonObject, lines: readonly ReviewedLine[]): JsonObject {
  const blockIds = new Map(lines.map(({ id, blockId }) => [id, blockId]));
  const judged = Array.isArray(output.coverageJudgements) ? output.coverageJudgements : [];
  return {
    coverageJudgements: judged.map((entry) => {
      const { citedBlockIds, ...judgement } = entry as JsonObject;
      return {
        ...judgement,
        citedBlockIds: (Array.isArray(citedBlockIds) ? citedBlockIds : []).map((id) =>
          typeof id === "string" ? (blockIds.get(id) ?? id) : id,
        ),
      };
    }),
  };
}

export function createRecruiterReviewAgent(deps: ProviderCriticAgentDependencies): CriticAgent {
  const { context } = deps;
  const execute = async (request: CriticRequest) => {
    const { runId, round, artifact, retrievedEvidence = [], candidateDirection, signal } = request;
    if (retrievedEvidence.length === 0) {
      throw deps.userError("Critique requires retrieved candidate evidence.");
    }
    await reportCallEvidence(deps.recordCallEvidence, {
      runId,
      call: "critic",
      role: "critic",
      round,
      retrievedEvidence,
    });
    const evidence = modelFacingRunEvidence(
      retrievedEvidence,
      createRequirementAchievementPlan(
        context.requirements,
        retrievedEvidence,
        await deps.mapEvidence?.(),
      ),
    );
    const aliases = createAuthorEvidenceAliases(retrievedEvidence.map(({ id }) => id));
    const lines = reviewedLines(artifact);
    const lineOf = new Map(lines.map(({ id, blockId }) => [blockId, id]));
    const judgement = criticCoverageJudgementParts(
      request.coverageJudgementRequests,
      context,
      artifact,
    );
    const judges = judgement.instructionsVersion !== undefined;
    const requests = judgement.input.coverageJudgementRequests as
      | readonly (JsonObject & { readonly candidates: readonly JsonObject[] })[]
      | undefined;
    const callInstructions = judges
      ? `${coverageJudgementInstructions} The blocks are the CV's lines: cite their ids.`
      : "coverageJudgements is empty.";
    const adapter = guardCallCost(
      await deps.createAdapter(deps.criticCompany, deps.criticModel, "critic"),
      request.remainingCostUsd,
    );
    const model = context.modelConfiguration.critic;
    const call: ModelRequest<JsonObject> = {
      contextSnapshotId: context.id,
      model,
      systemPrompt: `${recruiterReviewPrompt}\n\n${callInstructions}`,
      // The prompt, the context and the passages repeat every round, so later rounds read them
      // from the provider's cache.
      promptCache: {
        systemPrompt: recruiterReviewPrompt,
        callInstructions,
        stableInputMembers,
        outputSchemas: { [recruiterReviewOutputName]: recruiterReviewJsonSchema },
      },
      input: {
        ...aliases.toModel(
          toJson({
            context: deps.promptContext,
            retrievedEvidence: evidence.retrievedEvidence,
            achievementPlan: evidence.achievementPlan,
          }),
        ),
        ...toJson({
          printedPages: printedPages(artifact, context.writingPolicy?.preferences?.pageTarget),
          lines: lines.map(({ id, section, type, text }) => ({ id, section, type, text })),
          ...(candidateDirection === undefined
            ? {}
            : { candidateDirection: candidateDirection.text }),
          ...(requests === undefined
            ? {}
            : {
                coverageJudgementRequests: requests.map(({ candidates, ...asked }) => ({
                  ...asked,
                  candidates: candidates.map(({ blockId, text }) => ({
                    blockId: lineOf.get(String(blockId)) ?? blockId,
                    text,
                  })),
                })),
              }),
        }),
      },
      outputSchema: recruiterReviewJsonSchema,
      outputName: recruiterReviewOutputName,
      maxOutputTokens: criticOutputBudget(model),
      dataPolicy: deps.dataPolicy(deps.criticCompany),
      ...(signal === undefined ? {} : { signal }),
    };
    const response = await adapter.execute(call);
    try {
      const passages = retrievedEvidence.map(({ id, text }) => ({
        id: aliases.toModel([id])[0] as string,
        text,
      }));
      const findings = reviewFindings(response.output, lines, passages);
      const verdicts = judges ? withBlockIds(response.output, lines) : {};
      const critique = withResolvableFindingTargets(
        {
          ...parseCritique(toJson({ findings: [], ...verdicts }), judgement.instructionsVersion),
          findings,
        },
        artifact,
        context,
      );
      return responseExecution(response, critique);
    } catch (error) {
      throw invalidCritiqueError(response, error);
    }
  };
  return { execute };
}
