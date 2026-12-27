import type { ModelSelection } from "@draft-loop/domain";
import type { CriticAgent, CriticRequest } from "@draft-loop/orchestrator";
import type { BilledUsage, JsonObject, ModelRequest } from "@draft-loop/providers";
import type { DraftArtifact } from "@draft-loop/schemas";

import { createAuthorEvidenceAliases } from "../author-evidence-aliases.js";
import { measurePrintSize } from "../author-page-fit.js";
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
import {
  createRequirementAchievementPlan,
  type PreferredRequirementEvidence,
} from "../requirement-achievement-plan.js";
import {
  billedUsageOf,
  responseExecution,
  withBilledCall,
  withEarlierBill,
} from "../response-execution.js";
import { reportCallEvidence } from "../run-call-evidence.js";
import { criticOutputBudget } from "../run-model-profiles.js";
import { roomWorthUsing } from "./draft-notes.js";
import { type FirstReading, readAsStranger } from "./first-reading.js";
import { printedPages } from "./printed-pages.js";
import {
  type ReviewedLine,
  type ReviewMemory,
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

/** Room for the reviewer's thinking and its answer, within what the model can write. */
const reviewOutputTokens = 48_000;

const reviewOutputBudget = (model: ModelSelection): number =>
  Math.max(
    criticOutputBudget(model),
    Math.min(reviewOutputTokens, model.profile?.knownLimits.maxOutputTokens ?? 0),
  );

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

/** What a review is made from, whoever asks for it. */
export interface RecruiterReviewInput
  extends Pick<ProviderCriticAgentDependencies, "context" | "promptContext" | "dataPolicy"> {
  readonly company: string;
  readonly artifact: DraftArtifact;
  readonly lines: readonly ReviewedLine[];
  readonly retrievedEvidence: NonNullable<CriticRequest["retrievedEvidence"]>;
  readonly preferredEvidence: PreferredRequirementEvidence | undefined;
  /** The CV as it prints, and what a stranger kept from it. */
  readonly pages: readonly (readonly string[])[];
  readonly firstReading?: FirstReading | undefined;
  readonly candidateDirection?: CriticRequest["candidateDirection"];
  readonly coverageJudgementRequests?: CriticRequest["coverageJudgementRequests"];
  readonly earlierReviews?: CriticRequest["earlierReviews"];
  readonly signal?: AbortSignal | undefined;
}

/** The earlier reviews as the reviewer reads them, and what its next points are held to. */
function reviewMemory(
  { points, artifact }: NonNullable<CriticRequest["earlierReviews"]>,
  lines: readonly ReviewedLine[],
) {
  const before = new Set(reviewedLines(artifact).map(({ text }) => text));
  const now = new Set(lines.map(({ text }) => text));
  const removed = [...before].filter((text) => !now.has(text));
  const named = points.map((point, index) => ({ id: `P${index + 1}`, ...point }));
  const memory: ReviewMemory = {
    points: new Map(
      named.map(({ id, reply }) => [
        id,
        { closedByCandidate: reply?.from === "candidate" && !reply.done },
      ]),
    ),
    changed: new Set(lines.filter(({ text }) => !before.has(text)).map(({ id }) => id)),
    removedLines: removed.length > 0,
  };
  return {
    memory,
    input: {
      points: named.map(({ reply, ...point }) => ({
        ...point,
        ...(reply === undefined
          ? {}
          : { reply: { from: reply.from, done: reply.done, reason: reply.reason } }),
      })),
      removed,
    },
  };
}

/** The review's one call, and how to read its points. */
export function recruiterReviewCall(input: RecruiterReviewInput) {
  const { context, artifact, lines, retrievedEvidence, candidateDirection, signal } = input;
  const evidence = modelFacingRunEvidence(
    retrievedEvidence,
    createRequirementAchievementPlan(
      context.requirements,
      retrievedEvidence,
      input.preferredEvidence,
    ),
  );
  const aliases = createAuthorEvidenceAliases(retrievedEvidence.map(({ id }) => id));
  const lineOf = new Map(lines.map(({ id, blockId }) => [blockId, id]));
  const judgement = criticCoverageJudgementParts(
    input.coverageJudgementRequests,
    context,
    artifact,
  );
  const requests = judgement.input.coverageJudgementRequests as
    | readonly (JsonObject & { readonly candidates: readonly JsonObject[] })[]
    | undefined;
  const callInstructions =
    judgement.instructionsVersion === undefined
      ? "coverageJudgements is empty."
      : `${coverageJudgementInstructions} The blocks are the CV's lines: cite their ids.`;
  const model = context.modelConfiguration.critic;
  const print = measurePrintSize(artifact, context.writingPolicy?.preferences?.pageTarget);
  const earlier =
    input.earlierReviews === undefined ? undefined : reviewMemory(input.earlierReviews, lines);
  const call: ModelRequest<JsonObject> = {
    contextSnapshotId: context.id,
    model,
    systemPrompt: `${recruiterReviewPrompt}\n\n${callInstructions}`,
    // The prompt, the context and the passages repeat in every review of a run, so the later ones
    // read them from the provider's cache.
    promptCache: {
      systemPrompt: recruiterReviewPrompt,
      callInstructions,
      stableInputMembers,
      outputSchemas: { [recruiterReviewOutputName]: recruiterReviewJsonSchema },
    },
    input: {
      ...aliases.toModel(
        toJson({
          context: input.promptContext,
          retrievedEvidence: evidence.retrievedEvidence,
          achievementPlan: evidence.achievementPlan,
        }),
      ),
      ...toJson({
        printedPages: input.pages,
        print: {
          textPoints: print.bodyPt,
          jobsCutByAPageBreak: print.splitJobs,
          linesTooMany: print.linesToTake,
          linesFree: print.linesFree,
        },
        lines: lines.map(({ id, section, type, text }) => ({
          id,
          section,
          type,
          text,
          ...(earlier?.memory.changed.has(id) === true ? { changed: true } : {}),
        })),
        ...(earlier === undefined ? {} : { earlierReviews: earlier.input }),
        ...(input.firstReading === undefined ? {} : { firstReading: input.firstReading }),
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
    // The one call of a run that weighs the whole career against the job, so it may think.
    minimumEffort: "high",
    maxOutputTokens: reviewOutputBudget(model),
    dataPolicy: input.dataPolicy(input.company),
    ...(signal === undefined ? {} : { signal }),
  };
  const passages = retrievedEvidence.map(({ id, text }) => ({
    id: aliases.toModel([id])[0] as string,
    text,
  }));
  return {
    call,
    instructionsVersion: judgement.instructionsVersion,
    findingsOf: (output: unknown) =>
      reviewFindings(
        output,
        lines,
        passages,
        earlier?.memory,
        print.linesToTake === 0 && print.linesFree >= roomWorthUsing,
      ),
  };
}

export function createRecruiterReviewAgent(deps: ProviderCriticAgentDependencies): CriticAgent {
  const { context } = deps;
  const execute = async (request: CriticRequest) => {
    const { runId, round, artifact, retrievedEvidence = [] } = request;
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
    const lines = reviewedLines(artifact);
    const adapter = guardCallCost(
      await deps.createAdapter(deps.criticCompany, deps.criticModel, "critic"),
      request.remainingCostUsd,
    );
    const pages = printedPages(artifact, context.writingPolicy?.preferences?.pageTarget);
    let earlier: BilledUsage | undefined;
    const firstReading = await readAsStranger({
      context,
      promptContext: deps.promptContext,
      pages,
      dataPolicy: deps.dataPolicy(deps.criticCompany),
      signal: request.signal,
      send: async (first) => {
        const answered = await adapter.execute(first);
        earlier = { usage: answered.usage, cost: answered.cost };
        return answered;
      },
      failed: (error) => {
        earlier = billedUsageOf(error);
      },
    });
    const { call, instructionsVersion, findingsOf } = recruiterReviewCall({
      context,
      promptContext: deps.promptContext,
      dataPolicy: deps.dataPolicy,
      company: deps.criticCompany,
      artifact,
      lines,
      retrievedEvidence,
      pages,
      firstReading,
      preferredEvidence: await deps.mapEvidence?.(),
      candidateDirection: request.candidateDirection,
      coverageJudgementRequests: request.coverageJudgementRequests,
      earlierReviews: request.earlierReviews,
      signal: request.signal,
    });
    const response = await adapter.execute(call).catch((error: unknown) => {
      throw withEarlierBill(error, earlier);
    });
    try {
      const findings = findingsOf(response.output);
      const verdicts =
        instructionsVersion === undefined ? {} : withBlockIds(response.output, lines);
      const critique = withResolvableFindingTargets(
        {
          ...parseCritique(toJson({ findings: [], ...verdicts }), instructionsVersion),
          findings,
          // What blocks decides, so the verdict and the findings never disagree.
          verdict: findings.some(({ severity }) => severity === "error") ? "not-yet" : "send",
        },
        artifact,
        context,
      );
      const execution = responseExecution(response, critique);
      return earlier === undefined ? execution : withBilledCall(execution, earlier);
    } catch (error) {
      throw withEarlierBill(invalidCritiqueError(response, error), earlier);
    }
  };
  return { execute };
}
