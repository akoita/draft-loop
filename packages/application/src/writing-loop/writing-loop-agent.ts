import type { AuthorAgent, AuthorRequest } from "@draft-loop/orchestrator";
import {
  addBilledUsage,
  type BilledUsage,
  type JsonObject,
  type ModelRequest,
  type ModelResponse,
  ProviderAdapterError,
} from "@draft-loop/providers";
import type { ApplicationPlan } from "@draft-loop/schemas/application-plan";
import type { ValidationIssue } from "@draft-loop/validation";

import { createAuthorEvidenceAliases } from "../author-evidence-aliases.js";
import { measurePageFit, pageTargetFindings } from "../author-page-fit.js";
import { missingRoleFindings } from "../author-role-presence.js";
import { authorPromptCacheLifetime } from "../author-run-prefix.js";
import { guardCallCost } from "../call-cost-guard.js";
import { withDocumentLanguage } from "../document-language-instruction.js";
import type { ProviderAuthorAgentDependencies } from "../provider-author-agent.js";
import { requirementsWithoutEvidence } from "../requirement-achievement-plan.js";
import { billedUsageOf, responseExecution, withEarlierBill } from "../response-execution.js";
import { reportCallEvidence } from "../run-call-evidence.js";
import { criticOutputBudget } from "../run-model-profiles.js";
import { type DraftEvidence, draftEvidence } from "./draft-artifact.js";
import { draftNotes, missingContactNote, printSizeNote, removedLinesNote } from "./draft-notes.js";
import { readAsStranger } from "./first-reading.js";
import type { LineReason } from "./line-check.js";
import { type CvDraft, readWriterEdits, shownSections } from "./line-format.js";
import {
  lineReaderInput,
  lineReaderJsonSchema,
  lineReaderOutputName,
  lineReaderPrompt,
  readLineReading,
} from "./line-reader.js";
import { printedPages } from "./printed-pages.js";
import { recruiterReviewCall, reviewedLines } from "./recruiter-review-agent.js";
import {
  writerOutputName,
  writerRunOutputSchemas,
  writerRunPrefix,
  writerStableInputMembers,
  writerTurnInstructions,
} from "./writer-brief.js";
import { runWritingLoop, type WritingLoopResult } from "./writing-loop.js";

/*
 * The author agent of a run that writes with the loop (#4188). It answers the same request as the
 * drafting agent and returns the same artifact, so planning, review, approval and export do not
 * know which one wrote the CV.
 */

export const refusedLineCode = "line-left-out";
export const unreadLineCode = "line-not-compared";
export const missingContactCode = "contact-details-missing";

/** The part of a round's budget the loop may spend, so the review after it still fits. */
const loopBudgetShare = 0.75;

/** How often the writer hears that the print is small: past that, a turn costs more than it wins. */
const maximumPrintSizeTellings = 2;

/** The output budget of a writer without a model profile. */
const defaultWriterOutputTokens = 32_000;

type Execute = (request: ModelRequest<JsonObject>) => Promise<ModelResponse<JsonObject>>;

export interface WritingLoopAuthorDependencies
  extends Pick<
    ProviderAuthorAgentDependencies,
    | "context"
    | "promptContext"
    | "dataPolicy"
    | "authorCompany"
    | "authorModel"
    | "userError"
    | "recordAuthorInput"
    | "recordCallEvidence"
    | "preferredEvidence"
    | "roleFrame"
  > {
  readonly createAdapter: (
    company: string,
    modelId: string,
    role: "author" | "critic",
  ) => Promise<{ readonly execute: Execute }>;
}

const quoted = (reasons: readonly LineReason[]) => reasons.map(({ message }) => message).join(" ");

function loopFindings(result: WritingLoopResult): ValidationIssue[] {
  return [
    ...result.refused.map(({ line, reasons }) => ({
      code: refusedLineCode,
      category: "evidence" as const,
      severity: "warning" as const,
      message: `Left out of the CV: "${line.text}" ${quoted(reasons)} Add the line yourself if it is right.`,
    })),
    ...result.unread.map(({ text }) => ({
      code: unreadLineCode,
      category: "factuality" as const,
      severity: "warning" as const,
      message: `Not compared with your career evidence: "${text}" Read it before you approve.`,
    })),
  ];
}

/** What the reviewer and the person ask of this round, by the writer's line and section ids. */
function roundFindings(
  { findings, pendingAdjudication }: AuthorRequest,
  names: DraftEvidence["names"],
): JsonObject[] {
  const named = (id: string | undefined) => (id === undefined ? undefined : names.get(id));
  if (pendingAdjudication !== undefined) {
    // Only what the person accepted; a rejected finding is not mentioned at all.
    return pendingAdjudication.plan.decisions
      .filter(({ disposition }) => disposition === "accept")
      .map(({ severity, target, rationale, recommendedAction }) => ({
        severity,
        about: named(target.id) ?? "the CV",
        problem: rationale,
        action: recommendedAction,
      }));
  }
  // Coverage by word matching is no advice to a writer; the reviewer says what proof is missing.
  return findings
    .filter(({ code }) => code !== "uncovered-requirement")
    .map(({ severity, message, claimId, blockId, sectionId }) => ({
      severity,
      about: named(claimId) ?? named(blockId) ?? named(sectionId) ?? "the CV",
      problem: message,
    }));
}

const draftForWriter = (draft: CvDraft) => ({
  sections: draft.sections.map((section) => ({ ...section })),
  lines: draft.slots.flatMap(({ section, line }) =>
    line === undefined ? [] : [{ section, ...line }],
  ),
  refused: draft.slots.flatMap(({ section, refused }) =>
    refused === undefined
      ? []
      : [{ section, ...refused.line, reasons: refused.reasons.map(({ message }) => message) }],
  ),
});

/** One point of the early review, as a note on the CV. */
const secondReadingNote = (message: string, line: string | undefined) =>
  `A recruiter who read this CV${line === undefined ? "" : `, about ${line}`}: ${message} Correct a wrong fact; take any other point when it makes the CV stronger for this job.`;

/** An unusable writer answer; its bill is added with the rest of the step's. */
const unusable = ({ provider }: ModelResponse<JsonObject>) =>
  new ProviderAdapterError(provider, "invalid-response", "The writer returned no usable CV.", {
    retryable: true,
  });

const toJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as JsonObject;

/**
 * The plan's advice on what to lead with. Its cuts stay out: they name whole jobs and projects
 * before a line is written, so they can cut the best proof one of them holds.
 */
const planForWriter = ({ cuts: _cuts, ...plan }: ApplicationPlan): JsonObject => toJson(plan);

export function createWritingLoopAuthorAgent(deps: WritingLoopAuthorDependencies): AuthorAgent {
  const { context } = deps;
  const execute = async (request: AuthorRequest) => {
    const { runId, round, currentArtifact, retrievedEvidence = [], signal } = request;
    if (retrievedEvidence.length === 0) {
      throw deps.userError("Drafting requires retrieved candidate evidence.");
    }
    await deps
      .recordAuthorInput?.({
        runId,
        round,
        retrievedEvidence,
        uncoveredRequirementIds: requirementsWithoutEvidence(
          context.requirements,
          retrievedEvidence,
        ),
        ...(request.candidateDirection === undefined
          ? {}
          : { candidateDirection: request.candidateDirection }),
      })
      // Run history is best-effort here: the draft matters more than the record of its input.
      .catch(() => undefined);
    await reportCallEvidence(deps.recordCallEvidence, {
      runId,
      call: "writer",
      role: "author",
      round,
      retrievedEvidence,
    });

    const frame = await deps.roleFrame?.();
    const { author: writerModel, critic: readerModel } = context.modelConfiguration;
    const aliases = createAuthorEvidenceAliases(retrievedEvidence.map(({ id }) => id));
    const evidence = draftEvidence({
      executionId: request.executionId,
      context,
      retrievedEvidence,
      aliasOf: (id) => aliases.toModel([id])[0] as string,
      currentArtifact,
    });

    const writer = await deps.createAdapter(deps.authorCompany, deps.authorModel, "author");
    const reader = await deps.createAdapter(readerModel.company, readerModel.modelId, "critic");
    // One guard for both models: they spend the same budget.
    const guarded = guardCallCost(
      { execute: (call) => (call.model === readerModel ? reader : writer).execute(call) },
      request.remainingCostUsd === undefined
        ? undefined
        : request.remainingCostUsd * loopBudgetShare,
    );
    let billed: BilledUsage | undefined;
    const send: Execute = async (call) => {
      const response = await guarded.execute(call);
      const bill = { usage: response.usage, cost: response.cost };
      billed = billed === undefined ? bill : addBilledUsage(billed, bill);
      return response;
    };

    const preferred = await deps.preferredEvidence?.();
    const prefix = writerRunPrefix(context, deps.promptContext, retrievedEvidence, preferred);
    const stableInput = aliases.toModel(toJson(prefix.input));
    const callInstructions = withDocumentLanguage(writerTurnInstructions, context.language);
    const common = {
      contextSnapshotId: context.id,
      ...(signal === undefined ? {} : { signal }),
    };
    const writerResponses: ModelResponse<JsonObject>[] = [];

    /**
     * The review that follows, asked early, while the CV can still change. A first draft hears
     * every point. A revision already answers a review, so it hears only what must not stand,
     * such as a fact its new wording got wrong: no rewrite may follow the last review.
     */
    const secondReading = async (draft: CvDraft): Promise<readonly string[]> => {
      // Nothing new to read, or the person turned a point down: it must not come back here.
      const decisions = request.pendingAdjudication?.plan.decisions ?? [];
      const turnedDown = decisions.some(({ disposition }) => disposition !== "accept");
      if (draft === evidence.draft || turnedDown) return [];
      const { artifact, names } = evidence.build(draft);
      const lines = reviewedLines(artifact).map((line) => ({
        ...line,
        id: names.get(line.blockId) ?? line.id,
      }));
      const pages = printedPages(artifact, context.writingPolicy?.preferences?.pageTarget);
      const firstReading = await readAsStranger({
        context,
        promptContext: deps.promptContext,
        pages,
        dataPolicy: deps.dataPolicy(readerModel.company),
        signal,
        send,
        failed: (error) => {
          billed = addBilledUsage(billed, billedUsageOf(error));
        },
      });
      const { call, findingsOf } = recruiterReviewCall({
        context,
        promptContext: deps.promptContext,
        dataPolicy: deps.dataPolicy,
        company: readerModel.company,
        artifact,
        lines,
        retrievedEvidence,
        pages,
        firstReading,
        preferredEvidence: preferred,
        candidateDirection: request.candidateDirection,
        signal,
      });
      return findingsOf((await send(call)).output)
        .filter(
          ({ category, severity }) =>
            currentArtifact === null || category === "factuality" || severity === "error",
        )
        .map(({ message, claimId }) =>
          secondReadingNote(message, lines.find((line) => line.claimId === claimId)?.id),
        );
    };

    // A revision hears once about the lines it took out: a second telling would only cost a turn.
    let removalsTold = false;
    let printSizeTellings = maximumPrintSizeTellings;
    const review = (draft: CvDraft): readonly string[] => {
      if (shownSections(draft).length === 0) return ["The CV has no line yet."];
      const { artifact, names } = evidence.build(draft);
      const removed = removalsTold ? undefined : removedLinesNote(evidence.draft, draft);
      if (removed !== undefined) removalsTold = true;
      const notes = draftNotes({ artifact, context, frame, nameOf: (id) => names.get(id) });
      // A CV past its pages is told so above; its size matters once it fits.
      const small =
        printSizeTellings === 0
          ? undefined
          : printSizeNote(artifact, context.writingPolicy?.preferences?.pageTarget);
      if (small !== undefined) printSizeTellings -= 1;
      return [
        ...notes,
        ...(small === undefined ? [] : [small]),
        ...(removed === undefined ? [] : [removed]),
      ];
    };

    try {
      const result = await runWritingLoop({
        evidence: evidence.passages,
        ...(evidence.draft === undefined ? {} : { draft: evidence.draft }),
        write: async ({ turn, turnsLeft, draft, notes }) => {
          const response = await send({
            ...common,
            model: writerModel,
            systemPrompt: `${prefix.systemPrompt}\n\n${callInstructions}`,
            promptCache: {
              systemPrompt: prefix.systemPrompt,
              callInstructions,
              stableInputMembers: writerStableInputMembers,
              outputSchemas: writerRunOutputSchemas(context, aliases.aliases),
              lifetime: authorPromptCacheLifetime,
            },
            input: {
              ...stableInput,
              ...toJson({
                turn,
                turnsLeft,
                ...draftForWriter(draft),
                notes,
                findings: roundFindings(request, evidence.names),
                ...(evidence.kept.length === 0 ? {} : { morePassages: evidence.kept }),
                ...(request.candidateDirection === undefined
                  ? {}
                  : { candidateDirection: request.candidateDirection.text }),
                ...(request.applicationPlan === undefined
                  ? {}
                  : { applicationPlan: aliases.toModel(planForWriter(request.applicationPlan)) }),
              }),
            },
            outputSchema: writerRunOutputSchemas(context, aliases.aliases)[
              writerOutputName
            ] as JsonObject,
            outputName: writerOutputName,
            maxOutputTokens:
              writerModel.profile?.runtime.maxOutputTokens ?? defaultWriterOutputTokens,
            dataPolicy: deps.dataPolicy(deps.authorCompany),
          });
          writerResponses.push(response);
          try {
            return readWriterEdits(response.output);
          } catch {
            throw unusable(response);
          }
        },
        read: async (lines) => {
          const response = await send({
            ...common,
            model: readerModel,
            systemPrompt: lineReaderPrompt,
            input: lineReaderInput(lines),
            outputSchema: lineReaderJsonSchema(lines.map(({ line }) => line.id)),
            outputName: lineReaderOutputName,
            maxOutputTokens: criticOutputBudget(readerModel),
            dataPolicy: deps.dataPolicy(readerModel.company),
          });
          return readLineReading(response.output);
        },
        review,
        secondReading,
        keepAfter: (error) => {
          if (signal?.aborted === true) return false;
          // The loop goes on without this call, so its bill joins the step's here.
          billed = addBilledUsage(billed, billedUsageOf(error));
          return true;
        },
      });
      const last = writerResponses.at(-1);
      if (last === undefined) throw new Error("The writing loop ended without a writer turn.");
      if (shownSections(result.draft).length === 0) {
        throw unusable(last);
      }

      const { artifact } = evidence.build(result.draft);
      const contact = missingContactNote(artifact, frame, context.candidateInstructions);
      const outputFindings: ValidationIssue[] = [
        ...loopFindings(result),
        ...(frame === undefined
          ? []
          : missingRoleFindings(frame, artifact, context.candidateInstructions)),
        ...(contact === undefined
          ? []
          : [
              {
                code: missingContactCode,
                category: "coverage" as const,
                severity: "error" as const,
                message: contact,
              },
            ]),
        ...pageTargetFindings(
          measurePageFit(artifact, context.writingPolicy?.preferences?.pageTarget),
        ),
      ];
      return {
        ...responseExecution({ ...last, ...(billed ?? {}) }, artifact),
        ...(outputFindings.length === 0 ? {} : { outputFindings }),
        ...(currentArtifact === null ? {} : { revisionMode: "full" as const }),
      };
    } catch (error) {
      throw withEarlierBill(error, billed);
    }
  };
  return { execute };
}
