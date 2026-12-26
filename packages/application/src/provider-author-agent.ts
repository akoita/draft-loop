import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AuthorAgent, CandidateDirection } from "@draft-loop/orchestrator";
import type { JsonObject, ModelRequest, ModelResponse } from "@draft-loop/providers";
import {
  authorArtifactProposalJsonSchemaForEvidence,
  authorRevisionPatchJsonSchemaForEvidence,
  type DraftArtifact,
} from "@draft-loop/schemas";

import {
  type AuthorAdjudicationPrompt,
  authorPromptFitsPageTarget,
  authorPromptSupportsTargetedRevision,
  createAuthorAdjudicationPrompt,
} from "./author-adjudication.js";
import { contactRestoredFindings, restoreMissingContact } from "./author-contact-restore.js";
import { proposalIssues } from "./author-diagnostic-counts.js";
import { authorDraftSizes } from "./author-draft-sizes.js";
import { createAuthorEvidenceAliases } from "./author-evidence-aliases.js";
import { withOneExperienceSection, withoutRepeatedHeadings } from "./author-experience-sections.js";
import { withFinishedRoleLines } from "./author-finished-text.js";
import { revisionBase } from "./author-flagged-app-lines.js";
import { revisionNeedsFullRewrite } from "./author-full-rewrite.js";
import { ungroundedAuthorContentFindings } from "./author-grounded-filter.js";
import { createAuthorGroundingGuide } from "./author-grounding.js";
import { withPolishedLines } from "./author-line-polish.js";
import { roleHeaderFindings, settleLostRoleHeaders } from "./author-lost-role-headers.js";
import { omittedRequiredSectionFindings } from "./author-omitted-required-sections.js";
import {
  type AuthorPageFit,
  fitRevisionToPageTarget,
  measurePageFit,
  pageTargetFindings,
} from "./author-page-fit.js";
import {
  adjudicatedFollowUpPlan,
  automaticFollowUpPlan,
  followUpRevisionPatches,
} from "./author-revision-follow-up.js";
import { authorDraftLength } from "./author-revision-length-prompts.js";
import {
  authorRevisionKey,
  forgetAuthorRevision,
  rememberAuthorRevision,
  takeAuthorRevision,
} from "./author-revision-memory.js";
import { authorRevisionProposal, buildAuthorRevisionReport } from "./author-revision-report.js";
import { asRoundRevision } from "./author-revision-version.js";
import { orderExperienceRoles, rolesReorderedFindings } from "./author-role-order.js";
import { missingRoleFindings } from "./author-role-presence.js";
import {
  restoredRoleBlockPrefix,
  restoreMissingRoles,
  roleRestoredFindings,
} from "./author-role-restore.js";
import {
  authorPromptCacheLifetime,
  authorRunOutputSchemas,
  runStableInputMembers,
} from "./author-run-prefix.js";
import { restoreMissingSections, sectionRestoredFindings } from "./author-section-restore.js";
import {
  lostSelectionEntryFindings,
  missingSelectionEntryFindings,
  thinSelectionDraftFindings,
  withOneThinDraft,
} from "./author-selection-presence.js";
import {
  buildPatchedRevision,
  droppedRevisionEditFindings,
  withAddedUsage,
} from "./author-targeted-revision.js";
import { thinRetryFindings } from "./author-thin-retry.js";
import { withUnfinishedWorkLabels } from "./author-unfinished-work.js";
import { guardCallCost } from "./call-cost-guard.js";
import type { AuthorCvSelection, MustIncludeEntry } from "./cv-selection-author-input.js";
import {
  cvSelectionFillEnabled,
  fillMissingSelectionEntries,
  fillWithinPageTarget,
  type SelectionFill,
  type SelectionFillSkipReason,
  selectionFillFindings,
  selectionFillFlaggedFindings,
  selectionFillPageFindings,
  selectionFillSkipSentences,
} from "./cv-selection-fill.js";
import { entriesCarriedByDraft } from "./cv-selection-presence.js";
import { withDocumentLanguage } from "./document-language-instruction.js";
import { modelFacingRunEvidence } from "./model-facing-evidence.js";
import {
  authorEvidenceReferenceTableInstructions,
  modelFacingArtifactWithCompactEvidenceTable,
} from "./provider-artifact-input.js";
import { buildAuthorArtifactWithCapture } from "./rejected-author-capture.js";
import {
  createRequirementAchievementPlan,
  type PreferredRequirementEvidence,
  requirementsWithoutEvidence,
} from "./requirement-achievement-plan.js";
import { responseExecution } from "./response-execution.js";
import type { RoleFrame } from "./role-frame.js";
import { type RecordCallEvidence, reportCallEvidence } from "./run-call-evidence.js";

/** What one author step was given, handed to the optional recorder before the provider call. */
export interface AuthorInputRecord {
  readonly runId: string;
  readonly round: number;
  readonly retrievedEvidence: readonly ScoredEvidenceChunk[];
  readonly uncoveredRequirementIds: readonly string[];
  /** The candidate's direction for this round, when the step was sent one. */
  readonly candidateDirection?: CandidateDirection;
}

export interface ProviderAuthorAgentDependencies {
  readonly context: ContextSnapshot;
  /** The context with local-only selection and lineage removed. */
  readonly promptContext: ContextSnapshot;
  readonly dataPolicy: (company: string) => ModelRequest<JsonObject>["dataPolicy"];
  readonly createAdapter: (
    company: string,
    modelId: string,
    role: "author",
  ) => Promise<{
    readonly execute: (request: ModelRequest<JsonObject>) => Promise<ModelResponse<JsonObject>>;
  }>;
  readonly authorCompany: string;
  readonly authorModel: string;
  readonly authorProposalCaptureDirectory: string | undefined;
  /** Build the user-facing error raised when no candidate evidence was retrieved. */
  readonly userError: (message: string) => Error;
  /** Records the step's input in run history; a failure is dropped and never fails the run. */
  readonly recordAuthorInput?: (input: AuthorInputRecord) => Promise<void>;
  /** Records which evidence the step sent, as references (#3386). */
  readonly recordCallEvidence?: RecordCallEvidence | undefined;
  /** The map's candidates per requirement, when the writer use is on (#2983). */
  readonly preferredEvidence?: () => Promise<PreferredRequirementEvidence | undefined>;
  /** Reads back the run's recorded CV selection after a worker restart (#3786). */
  readonly restoreCvSelection?: ((runId: string) => Promise<unknown>) | undefined;
  /** The writer's view of the run's CV selection (#3570); absent sends none. */
  readonly cvSelection?: ((runId: string) => AuthorCvSelection | undefined) | undefined;
  /** The selection's must-include entries (#3572); absent checks none. */
  readonly selectionMustInclude?:
    | ((runId: string) => readonly MustIncludeEntry[] | undefined)
    | undefined;
  /** The selection's kept entries (#3573); absent compares no draft with it. */
  readonly selectionKept?: ((runId: string) => readonly MustIncludeEntry[] | undefined) | undefined;
  /** The must-include entries ready to add to a draft that lacks them (#3891); absent adds none. */
  readonly selectionFills?: ((runId: string) => readonly SelectionFill[] | undefined) | undefined;
  /** Whether missing must-include entries are added by code; defaults to the setting. */
  readonly fillMissingSelection?: boolean | undefined;
  /** The run's role frame (#3483); absent checks no role presence. */
  readonly roleFrame?: (() => Promise<RoleFrame | undefined>) | undefined;
}

/**
 * The provider-backed author agent.
 *
 * After a local validation rejection it remembers the rejected proposal and a
 * specific report in process memory; the next retry for the same run and
 * round sends both so the author revises instead of regenerating. Nothing
 * from that memory is persisted or placed in retry feedback. A proposal whose
 * grounding failures are confined to blocks is not rejected: the draft keeps
 * the grounded blocks and carries a warning finding with the counts.
 */
export function createProviderAuthorAgent(deps: ProviderAuthorAgentDependencies): AuthorAgent {
  const { context } = deps;
  const fillSelection = deps.fillMissingSelection ?? cvSelectionFillEnabled();
  /** The draft as the review will see it: the app's roles, lines and sections added, in order. */
  const completed = (
    written: DraftArtifact,
    frame: RoleFrame | undefined,
    fills: readonly SelectionFill[],
    settled: ReadonlySet<string>,
    fits?: (artifact: DraftArtifact) => boolean,
  ) => {
    const draft = withOneExperienceSection(withoutRepeatedHeadings(written), frame?.roles);
    // Roles first (#3893), so a restored role can receive its accomplishments (#3891).
    const roles =
      frame === undefined
        ? { artifact: draft, restored: [] }
        : restoreMissingRoles(draft, frame, context.candidateInstructions);
    const headed = withFinishedRoleLines(roles.artifact, restoredRoleBlockPrefix);
    // Sections last (#3914): a required section the draft still lacks is written from the profile.
    const withSections = (artifact: DraftArtifact) =>
      frame?.sectionFacts === undefined
        ? { artifact, restored: [] }
        : restoreMissingSections(
            artifact,
            frame.sectionFacts,
            context.outputConstraints.requiredSections,
            context.jobDescription,
          );
    const add = (chosen: readonly SelectionFill[]) =>
      fillMissingSelectionEntries(headed, chosen, frame?.roles, settled);
    const filled =
      fits === undefined
        ? add(fills)
        : fillWithinPageTarget(fills, add, (artifact) => fits(withSections(artifact).artifact));
    const sections = withSections(filled.artifact);
    // Order last (#3918): restored and written roles alike, newest first.
    const ordered = orderExperienceRoles(sections.artifact);
    return { artifact: ordered.artifact, roles, filled, sections, ordered };
  };
  /** The draft with missing must-include entries added (#3891), and the presence findings on it. */
  const roleFindings = async (
    written: DraftArtifact,
    runId: string,
    previous: Parameters<typeof lostSelectionEntryFindings>[1],
    settled: ReadonlySet<string>,
  ) => {
    const frame = await deps.roleFrame?.();
    // First, so the page measure counts the line. A CV nobody can answer is a defect everywhere,
    // so this does not wait for the selection fill's setting.
    const { artifact: draft, restored: restoredContact } = restoreMissingContact(
      withPolishedLines(withoutRepeatedHeadings(written)),
      frame?.sectionFacts ?? [],
      context.candidateInstructions,
    );
    const pageTarget = context.writingPolicy?.preferences?.pageTarget;
    const fills = deps.selectionFills?.(runId) ?? [];
    const result = fillSelection
      ? completed(draft, frame, fills, settled, (artifact) => {
          const { pages, targetPages } = measurePageFit(artifact, pageTarget);
          return pages <= targetPages;
        })
      : undefined;
    // After every other step, so neither a cut nor a revision drops a label (#4165).
    const unfinished = withUnfinishedWorkLabels(result?.artifact ?? draft);
    const { artifact } = unfinished;
    const added = result?.filled.added ?? [];
    const skipped = result?.filled.skipped ?? new Map<string, SelectionFillSkipReason>();
    const restoredRoles = result?.roles.restored ?? [];
    const restoredSections = result?.sections.restored ?? [];
    const reordered = result?.ordered.reordered ?? false;
    const stated = result?.filled.stated ?? new Set<string>();
    // A line left out on a finding, or for room, is reported on its own, not as lost (#4004).
    const explained = [...skipped].flatMap(([id, reason]) =>
      reason === "flagged" || reason === "page-target" ? [id] : [],
    );
    // Measured with the app's lines in it, as the person will export it (#4004).
    const pageMeasure = measurePageFit(artifact, pageTarget);
    const mustInclude = (deps.selectionMustInclude?.(runId) ?? []).filter(
      // A line taken out on a finding is not asked for again in the same breath.
      ({ id }) => !stated.has(id) && skipped.get(id) !== "flagged",
    );
    const kept = deps.selectionKept?.(runId) ?? [];
    const carried = entriesCarriedByDraft(mustInclude, artifact);
    const missing = new Set(mustInclude.filter(({ id }) => !carried.has(id)).map(({ id }) => id));
    return {
      artifact,
      pageMeasure,
      filled:
        added.length +
        restoredRoles.length +
        restoredSections.length +
        (reordered ? 1 : 0) +
        unfinished.labelled +
        (restoredContact ? 1 : 0),
      restoredSections,
      findings: [
        ...contactRestoredFindings(restoredContact),
        ...roleRestoredFindings(restoredRoles),
        ...sectionRestoredFindings(restoredSections),
        ...rolesReorderedFindings(reordered),
        ...unfinished.findings,
        ...selectionFillFindings(added),
        ...selectionFillPageFindings(fills, skipped),
        ...selectionFillFlaggedFindings(fills, skipped),
        ...(frame === undefined
          ? []
          : missingRoleFindings(frame, artifact, context.candidateInstructions)),
        ...missingSelectionEntryFindings(
          mustInclude,
          artifact,
          new Map([...skipped].map(([id, reason]) => [id, selectionFillSkipSentences[reason]])),
        ),
        ...lostSelectionEntryFindings(
          kept,
          previous,
          artifact,
          new Set([...missing, ...stated, ...explained]),
        ),
        // A line left out for room does not make the draft thin.
        ...thinSelectionDraftFindings(
          kept.filter(({ id }) => skipped.get(id) !== "page-target"),
          artifact,
          pageMeasure.linesOver > 0,
          stated,
        ),
      ],
    };
  };
  return {
    execute: async ({
      executionId,
      runId,
      round,
      currentArtifact: submittedArtifact,
      findings,
      pendingAdjudication,
      retryFeedback,
      candidateDirection,
      applicationPlan,
      requirementCoverage,
      retrievedEvidence = [],
      remainingCostUsd,
      signal,
    }) => {
      const achievementPlan = createRequirementAchievementPlan(
        context.requirements,
        retrievedEvidence,
        await deps.preferredEvidence?.(),
      );
      if (achievementPlan.status === "no-evidence") {
        throw deps.userError("Drafting requires retrieved candidate evidence.");
      }
      // The writer revises its own lines and the app's flagged ones (#4004); the app adds its
      // other lines again afterwards (#3925).
      const base =
        submittedArtifact === null
          ? undefined
          : revisionBase({
              artifact: submittedArtifact,
              findings,
              retrievedEvidence,
              evidenceManifest: context.evidenceManifest,
              directed: candidateDirection !== undefined,
            });
      const currentArtifact = base?.artifact ?? null;
      const settled = base?.settled ?? new Set<string>();
      await deps.restoreCvSelection?.(runId);
      try {
        // Every requirement a sent chunk speaks to counts as matched, not only the one the plan
        // gave that chunk to (#1775).
        await deps.recordAuthorInput?.({
          runId,
          round,
          retrievedEvidence,
          uncoveredRequirementIds: requirementsWithoutEvidence(
            context.requirements,
            retrievedEvidence,
          ),
          ...(candidateDirection === undefined ? {} : { candidateDirection }),
        });
      } catch {
        // Run history is best-effort here: the draft matters more than the record of its input.
      }
      await reportCallEvidence(deps.recordCallEvidence, {
        runId,
        call: "writer",
        role: "author",
        round,
        retrievedEvidence,
      });
      const revisionKey = authorRevisionKey(runId, round);
      const promptVersion = context.modelConfiguration.author.promptTemplateVersion;
      const maxOutputTokens = context.modelConfiguration.author.profile?.runtime.maxOutputTokens;
      const groundingGuide = createAuthorGroundingGuide(retrievedEvidence);
      const pageTarget = context.writingPolicy?.preferences?.pageTarget;
      const fitsPageTarget = authorPromptFitsPageTarget(promptVersion);
      const modelEvidence = modelFacingRunEvidence(retrievedEvidence, achievementPlan);
      const evidenceAliases = createAuthorEvidenceAliases(retrievedEvidence.map(({ id }) => id));
      const adapter = guardCallCost(
        await deps.createAdapter(deps.authorCompany, deps.authorModel, "author"),
        remainingCostUsd,
      );
      const callAuthor = async (
        prompt: AuthorAdjudicationPrompt,
        outputSchema: JsonObject,
        outputName: string,
        revisedArtifact = currentArtifact,
        revisedFindings = findings,
      ): Promise<ModelResponse<JsonObject>> => {
        // The language sentence ends the call's own instructions, after the run-stable prefix.
        const authorPrompt = withAuthorDocumentLanguage(prompt, context.language);
        const {
          outputBudget,
          groundingGuide: promptGuide,
          ...turnInput
        } = authorPrompt.providerInput;
        const { systemPrompt, callInstructions } = authorPrompt;
        const runInstructions = systemPrompt.slice(
          0,
          systemPrompt.length - callInstructions.length,
        );
        const request: ModelRequest<JsonObject> = {
          contextSnapshotId: context.id,
          model: context.modelConfiguration.author,
          systemPrompt: `${systemPrompt}\n\n${authorEvidenceReferenceTableInstructions}`,
          // A provider with an explicit prompt cache sends the call's own instructions after
          // the run-stable input, so every author call of the run shares one cached prefix.
          promptCache: {
            systemPrompt: `${runInstructions}\n\n${authorEvidenceReferenceTableInstructions}`,
            callInstructions,
            stableInputMembers: runStableInputMembers,
            outputSchemas: authorRunOutputSchemas(context, evidenceAliases.aliases),
            lifetime: authorPromptCacheLifetime,
          },
          // Members that stay the same for every round of a run come first, so a
          // provider's prompt-prefix cache can reuse them; per-call members follow.
          input: evidenceAliases.toModel(
            JSON.parse(
              JSON.stringify({
                context: deps.promptContext,
                retrievedEvidence: modelEvidence.retrievedEvidence,
                achievementPlan: modelEvidence.achievementPlan,
                groundingGuide: promptGuide,
                outputBudget,
                runId,
                round,
                executionId,
                currentArtifact:
                  revisedArtifact === null
                    ? null
                    : modelFacingArtifactWithCompactEvidenceTable(
                        revisedArtifact,
                        context,
                        retrievedEvidence,
                      ),
                findings: revisedFindings,
                ...turnInput,
              }),
            ) as JsonObject,
          ),
          outputSchema,
          outputName,
          maxOutputTokens: outputBudget.maxOutputTokens,
          dataPolicy: deps.dataPolicy(deps.authorCompany),
          ...(signal === undefined ? {} : { signal }),
        };
        const modelResponse = await adapter.execute(request);
        return { ...modelResponse, output: evidenceAliases.fromModel(modelResponse.output) };
      };

      // A revision of an existing draft asks for block-level edits when the recorded prompt version
      // states them. A patch that cannot be used falls back to the full-proposal revision below,
      // within this same attempt; a retry after a rejection always revises the full proposal, and
      // so does a revision of a draft that misses most of what it should hold (#3417).
      let patchResponse: ModelResponse<JsonObject> | undefined;
      let patchRejection: string | undefined;
      if (
        currentArtifact !== null &&
        retryFeedback === undefined &&
        authorPromptSupportsTargetedRevision(promptVersion) &&
        !revisionNeedsFullRewrite({
          findings,
          requirementCoverage,
          applicationPlan,
          currentArtifact: submittedArtifact ?? currentArtifact,
        })
      ) {
        const askForPatch = (
          adjudication: typeof pendingAdjudication,
          revisedArtifact: NonNullable<typeof currentArtifact>,
          revisedFindings = findings,
          pageFit?: AuthorPageFit,
        ) =>
          callAuthor(
            createAuthorAdjudicationPrompt(
              promptVersion,
              adjudication,
              undefined,
              groundingGuide,
              undefined,
              maxOutputTokens,
              requirementCoverage,
              candidateDirection,
              "patch",
              applicationPlan,
              deps.cvSelection?.(runId),
              authorDraftLength(revisedArtifact, pageTarget),
              pageFit,
            ),
            authorRevisionPatchJsonSchemaForEvidence(evidenceAliases.aliases) as JsonObject,
            "author_revision_patch",
            revisedArtifact,
            revisedFindings,
          );
        patchResponse = await askForPatch(pendingAdjudication, currentArtifact);
        const patched = buildPatchedRevision(patchResponse, {
          executionId,
          context,
          currentArtifact,
          retrievedEvidence,
          // An automatic round has no adjudication, so there is no finding an edit could name
          // (#2855): its finding ids are ignored instead of rejecting the edit.
          acceptedFindingIds: pendingAdjudication?.plan.decisions
            .filter(({ disposition }) => disposition === "accept")
            .map(({ findingId }) => findingId),
        });
        if (!patched.ok) patchRejection = patched.reason;
        if (patched.ok) {
          forgetAuthorRevision(revisionKey);
          // One request answers few findings: those still open are asked again, a few at a time.
          const followed = await followUpRevisionPatches({
            plan:
              pendingAdjudication === undefined
                ? automaticFollowUpPlan(findings, (group, revisedArtifact) =>
                    askForPatch(undefined, revisedArtifact, group),
                  )
                : adjudicatedFollowUpPlan(pendingAdjudication, patched.edits, askForPatch),
            first: { response: patchResponse, patched },
            patchInputs: { executionId, context, retrievedEvidence },
            remainingCostUsd,
          });
          // A revised draft measured past its page target is shortened by its own request (#3772).
          const frame = fitsPageTarget && fillSelection ? await deps.roleFrame?.() : undefined;
          const mustAdd = (deps.selectionFills?.(runId) ?? []).filter(
            ({ tier }) => tier !== "should-include",
          );
          const fitted = fitsPageTarget
            ? await fitRevisionToPageTarget({
                response: followed.response,
                artifact: followed.artifact,
                before: currentArtifact,
                pageTarget,
                // The lines the app will add take room too (#4004).
                ...(fillSelection
                  ? {
                      complete: (artifact: DraftArtifact) =>
                        completed(artifact, frame, mustAdd, settled).artifact,
                    }
                  : {}),
                ask: (pageFit, revisedArtifact) =>
                  askForPatch(undefined, revisedArtifact, [], pageFit),
                patchInputs: { executionId, context, retrievedEvidence },
                remainingCostUsd,
                firstCostUsd: patchResponse.cost.estimatedUsd,
              })
            : undefined;
          const revised = fitted ?? { ...followed, cuts: 0 };
          const presence = await roleFindings(revised.artifact, runId, submittedArtifact, settled);
          const droppedEditFindings = [
            ...droppedRevisionEditFindings(followed.droppedEdits),
            ...ungroundedAuthorContentFindings({
              removedBlocks: 0,
              shortenedBlocks: followed.shortenedBlocks,
            }),
            ...omittedRequiredSectionFindings(
              patched.omittedRequiredSections.filter(
                (section) => !presence.restoredSections.includes(section),
              ),
            ),
            ...presence.findings,
            ...(fitted === undefined ? [] : pageTargetFindings(presence.pageMeasure)),
          ];
          return {
            // One version per round, whatever number of patches made it (#3953).
            ...responseExecution(
              revised.response,
              asRoundRevision(presence.artifact, currentArtifact),
            ),
            ...(droppedEditFindings.length === 0 ? {} : { outputFindings: droppedEditFindings }),
            // Later patches name blocks of the draft the earlier ones made, so their keys do not
            // describe this round's change; attribution is then read from the two drafts.
            ...(followed.followUps === 0 && revised.cuts === 0 && presence.filled === 0
              ? { appliedEdits: patched.edits }
              : {}),
            revisionMode: "patch" as const,
            ...(followed.droppedEdits === 0 ? {} : { droppedRevisionEdits: followed.droppedEdits }),
          };
        }
      }

      const revision = retryFeedback === undefined ? undefined : takeAuthorRevision(revisionKey);
      const response = withAddedUsage(
        await callAuthor(
          createAuthorAdjudicationPrompt(
            promptVersion,
            pendingAdjudication,
            retryFeedback,
            groundingGuide,
            revision,
            maxOutputTokens,
            requirementCoverage,
            candidateDirection,
            undefined,
            applicationPlan,
            deps.cvSelection?.(runId),
            authorDraftLength(currentArtifact, pageTarget),
          ),
          authorArtifactProposalJsonSchemaForEvidence(evidenceAliases.aliases) as JsonObject,
          "author_artifact_proposal",
        ),
        patchResponse,
      );
      const frame = await deps.roleFrame?.();
      const grounded = await buildAuthorArtifactWithCapture(
        response,
        {
          executionId,
          context,
          currentArtifact,
          retrievedEvidence,
          requiredSections: context.outputConstraints.requiredSections,
          roles: frame?.roles,
          // With no draft to fall back on, one emptied section is a finding, not a refusal (#4005).
          ...(currentArtifact === null || retryFeedback !== undefined
            ? { keepWithoutEmptiedSections: true }
            : {}),
        },
        deps.authorProposalCaptureDirectory,
        (validationInputs, error) =>
          rememberAuthorRevision(revisionKey, {
            rejectedProposal: authorRevisionProposal(validationInputs),
            report: buildAuthorRevisionReport(validationInputs, proposalIssues(error)),
          }),
      );
      forgetAuthorRevision(revisionKey);
      const draftSizes = authorDraftSizes({
        proposal: response.output,
        artifact: grounded.artifact,
        removedBlocks: grounded.removedBlocks,
        shortenedBlocks: grounded.shortenedBlocks,
        omittedRequiredSections: grounded.omittedRequiredSections,
        revisedRejectedProposal: revision !== undefined,
      });
      const headed = settleLostRoleHeaders(grounded.artifact, grounded.lostHeaders, frame);
      const presence = await roleFindings(headed.artifact, runId, submittedArtifact, settled);
      const outputFindings = withOneThinDraft([
        ...ungroundedAuthorContentFindings(grounded),
        ...roleHeaderFindings(grounded.replacedHeaders + headed.replaced, headed.leftOut),
        ...omittedRequiredSectionFindings(
          grounded.omittedRequiredSections.filter(
            (section) => !presence.restoredSections.includes(section),
          ),
        ),
        ...(revision === undefined
          ? []
          : thinRetryFindings(revision.rejectedProposal, grounded.artifact)),
        ...presence.findings,
        ...(fitsPageTarget ? pageTargetFindings(presence.pageMeasure) : []),
      ]);
      return {
        ...responseExecution(response, presence.artifact),
        ...(outputFindings.length === 0 ? {} : { outputFindings }),
        draftSizes,
        ...(currentArtifact === null
          ? {}
          : {
              revisionMode:
                patchResponse === undefined ? ("full" as const) : ("patch-fallback" as const),
            }),
        ...(patchRejection === undefined ? {} : { patchRejection }),
      };
    },
  };
}

/** The author prompt with the document language's sentence at the end of its call instructions. */
function withAuthorDocumentLanguage(
  prompt: AuthorAdjudicationPrompt,
  language: string,
): AuthorAdjudicationPrompt {
  const callInstructions = withDocumentLanguage(prompt.callInstructions, language);
  if (callInstructions === prompt.callInstructions) return prompt;
  return {
    ...prompt,
    systemPrompt: `${prompt.systemPrompt.slice(0, prompt.systemPrompt.length - prompt.callInstructions.length)}${callInstructions}`,
    callInstructions,
  };
}
