import type { AuthorAgent, AuthorRequest, PointReply } from "@draft-loop/orchestrator";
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
import {
  draftNotes,
  freeRoomNote,
  missingContactNote,
  printSizeNote,
  removedLinesNote,
} from "./draft-notes.js";
import type { LineReason } from "./line-check.js";
import { type CvDraft, type PointAnswer, readWriterEdits, shownSections } from "./line-format.js";
import {
  lineReaderInput,
  lineReaderJsonSchema,
  lineReaderOutputName,
  lineReaderPrompt,
  readLineReading,
} from "./line-reader.js";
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

/** The words of each finding the person decided on; a decision holds only the person's reason. */
const problemsById = ({ report }: NonNullable<AuthorRequest["pendingAdjudication"]>) =>
  new Map(report.findings.map(({ id, rationale }) => [id, rationale]));

/** What the reviewer and the person ask of this round, by the writer's ids. */
function roundFindings(
  { findings, pendingAdjudication }: AuthorRequest,
  names: DraftEvidence["names"],
): JsonObject[] {
  const named = (id: string | undefined) => (id === undefined ? undefined : names.get(id));
  if (pendingAdjudication !== undefined) {
    // Only what the person accepted; a rejected finding is not mentioned at all.
    const problemOf = problemsById(pendingAdjudication);
    return pendingAdjudication.plan.decisions
      .filter(({ disposition }) => disposition === "accept")
      .map(({ findingId, severity, target, rationale, recommendedAction }, index) => ({
        id: `F${index + 1}`,
        severity,
        about: named(target.id) ?? "the CV",
        problem: problemOf.get(findingId) ?? rationale,
        action: recommendedAction,
        candidateSays: rationale,
      }));
  }
  // Coverage by word matching is no advice to a writer; the reviewer says what proof is missing.
  return findings
    .filter(({ code }) => code !== "uncovered-requirement")
    .map(({ severity, message, claimId, blockId, sectionId }, index) => ({
      id: `F${index + 1}`,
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

/** What the next review hears about this round's points: the writer's answers, the person's no. */
function pointReplies(
  { pendingAdjudication }: AuthorRequest,
  findings: readonly JsonObject[],
  answers: ReadonlyMap<string, PointAnswer>,
): readonly PointReply[] {
  const problemOf =
    pendingAdjudication === undefined ? undefined : problemsById(pendingAdjudication);
  const turnedDown = (pendingAdjudication?.plan.decisions ?? []).filter(
    ({ disposition }) => disposition === "reject",
  );
  return [
    ...findings.flatMap(({ id, problem }) => {
      const answer = answers.get(String(id));
      return answer === undefined
        ? []
        : [
            {
              point: String(problem),
              from: "writer" as const,
              done: answer.done,
              reason: answer.reason,
            },
          ];
    }),
    ...turnedDown.map(({ findingId, rationale }) => ({
      point: problemOf?.get(findingId) ?? rationale,
      from: "candidate" as const,
      done: false,
      reason: rationale,
    })),
  ];
}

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

    const findings = roundFindings(request, evidence.names);
    const answers = new Map<string, PointAnswer>();

    // A revision hears once about the lines it took out: a second telling would only cost a turn.
    let removalsTold = false;
    let printSizeTellings = maximumPrintSizeTellings;
    let freeRoomTold = false;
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
      const room = freeRoomTold
        ? undefined
        : freeRoomNote(artifact, context.writingPolicy?.preferences?.pageTarget);
      if (room !== undefined) freeRoomTold = true;
      return [
        ...notes,
        ...(small === undefined ? [] : [small]),
        ...(room === undefined ? [] : [room]),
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
                findings,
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
            const edits = readWriterEdits(response.output);
            for (const answer of edits.answers) answers.set(answer.finding, answer);
            return edits;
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
      const replies = pointReplies(request, findings, answers);
      return {
        ...responseExecution({ ...last, ...(billed ?? {}) }, artifact),
        ...(outputFindings.length === 0 ? {} : { outputFindings }),
        ...(replies.length === 0 ? {} : { pointReplies: replies }),
        ...(currentArtifact === null ? {} : { revisionMode: "full" as const }),
      };
    } catch (error) {
      throw withEarlierBill(error, billed);
    }
  };
  return { execute };
}
