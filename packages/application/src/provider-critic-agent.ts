import type { ContextSnapshot } from "@draft-loop/domain";
import {
  type AgentExecution,
  CallCostBudgetError,
  type CriticAgent,
  type Critique,
} from "@draft-loop/orchestrator";
import {
  addBilledUsage,
  type BilledUsage,
  type JsonObject,
  type ModelRequest,
  type ModelResponse,
} from "@draft-loop/providers";

import { mapWithBoundedConcurrency } from "./bounded-concurrency.js";
import { guardCallCost } from "./call-cost-guard.js";
import { withCandidateDirection } from "./candidate-direction.js";
import * as criticPrompt from "./critic-adjudication.js";
import { withApplicationPlan } from "./critic-application-plan.js";
import {
  criticCoverageJudgementParts,
  critiqueOutputSchemaFor,
  invalidCritiqueError,
  parseCritique,
  withResolvableFindingTargets,
} from "./critic-critique-contract.js";
import { withCriticLanguageReview } from "./critic-document-language.js";
import { capBlockingOmissions, isOmissionFindingCode } from "./critic-omission.js";
import {
  blockingOmissionCheckFindings,
  ledgerChunkPrefix,
  mergeOmissionChecks,
  type OmissionCheckOmission,
  omissionCheckFindings,
  omissionCheckInputs,
  omissionCheckOutputSchema,
  omissionCheckReadsLedger,
  omissionCheckScope,
  omissionCheckSystemPromptFor,
  parseOmissionCheck,
} from "./critic-omission-check.js";
import { criticRanksOmissions, rankOmissionChecks } from "./critic-omission-ranking.js";
import { omissionsTheCvLacks } from "./critic-omission-stated.js";
import {
  criticCallInstructions,
  criticRunOutputSchemas,
  criticRunPrefix,
  criticStableInputMembers,
} from "./critic-run-prefix.js";
import type { LedgerOmissionEntry } from "./cv-selection-author-input.js";
import { entriesCarriedByDraft, entryStatedBy } from "./cv-selection-presence.js";
import * as providerArtifactInput from "./provider-artifact-input.js";
import type { PreferredRequirementEvidence } from "./requirement-achievement-plan.js";
import type { GradedRequirementEvidenceMap } from "./requirement-evidence-grade.js";
import { responseExecution, withBilledCall, withEarlierBill } from "./response-execution.js";
import { type RecordCallEvidence, reportCallEvidence } from "./run-call-evidence.js";
import { criticOutputBudget } from "./run-model-profiles.js";
import {
  gradeRunRequirementEvidence,
  type RequirementEvidenceGradeHook,
} from "./run-requirement-evidence-grade.js";
import { withoutUnsupportedEvidence } from "./run-requirement-evidence-map.js";

/** How many omission check slices run at once: enough to cut the wait, few enough for rate limits. */
export const omissionCheckConcurrency = 4;

export interface ProviderCriticAgentDependencies {
  readonly context: ContextSnapshot;
  /** The context with local-only selection and lineage removed. */
  readonly promptContext: ContextSnapshot;
  readonly dataPolicy: (company: string) => ModelRequest<JsonObject>["dataPolicy"];
  readonly createAdapter: (
    company: string,
    modelId: string,
    role: "critic",
  ) => Promise<{
    readonly execute: (request: ModelRequest<JsonObject>) => Promise<ModelResponse<JsonObject>>;
  }>;
  readonly criticCompany: string;
  readonly criticModel: string;
  /** Build the user-facing error raised when no candidate evidence was retrieved. */
  readonly userError: (message: string) => Error;
  /** Records which evidence the critique was sent, as references (#3386). */
  readonly recordCallEvidence?: RecordCallEvidence | undefined;
  /** Grades the run's requirement-evidence map on the first round (#2996); absent grades none. */
  readonly evidenceGrade?: RequirementEvidenceGradeHook | undefined;
  /**
   * The map's candidates per requirement when the critic use is on (#2983): they drive the
   * critic's achievement plan and cite chunks for the omission check's themes. Absent uses words.
   */
  readonly mapEvidence?: (() => Promise<PreferredRequirementEvidence | undefined>) | undefined;
  /** Reads back the run's recorded CV selection after a worker restart (#3786). */
  readonly restoreCvSelection?: ((runId: string) => Promise<unknown>) | undefined;
  /** The run's ledger entries, so each omission names the entry it states (#3581). */
  readonly ledgerEntries?:
    | ((runId: string) => readonly LedgerOmissionEntry[] | undefined)
    | undefined;
}

/** The provider-backed critic: independent review of one draft against the retrieved evidence. */
export function createProviderCriticAgent(deps: ProviderCriticAgentDependencies): CriticAgent {
  const { context } = deps;
  const promptVersion = context.modelConfiguration.critic.promptTemplateVersion;
  // The run's graded map, kept in process memory once the first round grades it, so later rounds'
  // omission checks also leave out the pairs the grade rejected. A resumed run starts ungraded.
  let graded: GradedRequirementEvidenceMap | undefined;
  const evidenceGrade: RequirementEvidenceGradeHook | undefined =
    deps.evidenceGrade === undefined
      ? undefined
      : {
          ...deps.evidenceGrade,
          record: async (runId, map) => {
            graded = map;
            await deps.evidenceGrade?.record(runId, map);
          },
        };
  return {
    execute: async ({
      executionId,
      runId,
      round,
      artifact,
      deterministicFindings,
      coverageJudgementRequests,
      candidateDirection,
      applicationPlan,
      retrievedEvidence = [],
      remainingCostUsd,
      signal,
    }) => {
      const judgementFor = (requests: typeof coverageJudgementRequests) =>
        withApplicationPlan(
          withCandidateDirection(
            criticCoverageJudgementParts(requests, context, artifact),
            candidateDirection,
          ),
          applicationPlan,
          promptVersion,
        );
      const judgement = judgementFor(coverageJudgementRequests);
      const judgesCoverage = judgement.instructionsVersion !== undefined;
      const basePrompt = criticPrompt.create(promptVersion);
      const mapEvidence = await deps.mapEvidence?.();
      const prefix = criticRunPrefix(
        context,
        deps.promptContext,
        retrievedEvidence,
        applicationPlan !== undefined,
        mapEvidence,
      );
      if (prefix.input.achievementPlan.status === "no-evidence") {
        throw deps.userError("Critique requires retrieved candidate evidence.");
      }
      await reportCallEvidence(deps.recordCallEvidence, {
        runId,
        call: "critic",
        role: "critic",
        round,
        retrievedEvidence,
      });
      const request: ModelRequest<JsonObject> = {
        contextSnapshotId: context.id,
        model: context.modelConfiguration.critic,
        systemPrompt: withCriticLanguageReview(
          judgement.systemPrompt(basePrompt),
          context.language,
        ),
        // Every critic call of a run, the plan review included, sends the same instructions,
        // output format and leading input, so a provider's prompt cache written by the first call
        // is read by the later ones. Coverage-judgement and candidate-direction instructions vary
        // by round, so they follow the cached prefix (#1986).
        promptCache: {
          systemPrompt: prefix.systemPrompt,
          callInstructions: criticCallInstructions(
            judgesCoverage,
            candidateDirection,
            context.language,
          ),
          stableInputMembers: criticStableInputMembers,
          outputSchemas: criticRunOutputSchemas(promptVersion),
        },
        input: JSON.parse(
          JSON.stringify({
            ...prefix.input,
            runId,
            round,
            executionId,
            artifact: criticPrompt.criticReadsCompactEvidenceTable(promptVersion)
              ? providerArtifactInput.modelFacingArtifactWithCompactEvidenceTable(
                  artifact,
                  context,
                  retrievedEvidence,
                )
              : providerArtifactInput.modelFacingArtifactWithEvidenceTable(artifact, context),
            deterministicFindings,
            ...judgement.input,
          }),
        ) as JsonObject,
        outputSchema: critiqueOutputSchemaFor(promptVersion),
        outputName: "draft_critique",
        maxOutputTokens: criticOutputBudget(context.modelConfiguration.critic),
        dataPolicy: deps.dataPolicy(deps.criticCompany),
        ...(signal === undefined ? {} : { signal }),
      };
      const adapter = guardCallCost(
        await deps.createAdapter(deps.criticCompany, deps.criticModel, "critic"),
        remainingCostUsd,
      );
      // The omission check (#2039) goes first: it is the cheap call, and the guard counts what it
      // spent before pricing the critique. When the critique is then refused, the error carries
      // the check's bill so the run's record still counts it. The check carries the critic's own
      // output budget: a provider adapter refuses a request whose budget differs from the
      // selected profile's, which is how the 2026-11-01 r10 run of reference G lost its
      // critique before the check was sent (#2044). A v10 run makes one call per slice of the
      // retrieved evidence (#2046); a refusal mid-way carries what the earlier slices billed.
      let billed: BilledUsage | undefined;
      // Every terminal error carries what the earlier calls billed plus what the failing call
      // billed itself, once (#3788): an invalid critique used to carry its own response only.
      const withBill = (error: unknown) => withEarlierBill(error, billed);
      // The slices are independent, so a few run at once (#2233); the guard reserves each call's
      // worst cost before sending it, so calls in flight together still fit the run's budget.
      // The evidence grade (#2996) is one call on the first round, billed like the check slices.
      // It never fails the critique: a failed call is recorded as such inside the step.
      if (evidenceGrade !== undefined && round === 1) {
        try {
          const gradeBill = await gradeRunRequirementEvidence({
            hook: evidenceGrade,
            requirements: context.requirements ?? [],
            runId,
            call: (call) =>
              adapter.execute({
                contextSnapshotId: context.id,
                model: context.modelConfiguration.critic,
                ...call,
                maxOutputTokens: criticOutputBudget(context.modelConfiguration.critic),
                dataPolicy: deps.dataPolicy(deps.criticCompany),
                ...(signal === undefined ? {} : { signal }),
              }),
            ...(signal === undefined ? {} : { signal }),
          });
          if (gradeBill !== undefined) billed = addBilledUsage(billed, gradeBill);
        } catch (error) {
          if (signal?.aborted === true) throw error;
        }
      }
      // The slices follow the grade, so a chunk it rejected for a requirement is not cited for it.
      const scope = omissionCheckScope(promptVersion);
      await deps.restoreCvSelection?.(runId);
      const entries = deps.ledgerEntries?.(runId);
      // A v13 check also reads the ledger entries the draft does not carry (#3583).
      const carried =
        entries === undefined || !omissionCheckReadsLedger(promptVersion)
          ? undefined
          : entriesCarriedByDraft(entries, artifact);
      const ledgerChunks =
        entries === undefined || carried === undefined
          ? []
          : entries
              .filter(({ id }) => !carried.has(id))
              .map(({ id, role, text }) => ({
                id: `${ledgerChunkPrefix}${id}`,
                themeIds: [],
                text: role === "" ? text : `${role}: ${text}`,
              }));
      const slices =
        scope === undefined
          ? []
          : omissionCheckInputs(
              artifact,
              retrievedEvidence,
              applicationPlan,
              context.requirements,
              prefix.input.achievementPlan,
              scope,
              mapEvidence === undefined
                ? undefined
                : withoutUnsupportedEvidence(mapEvidence, graded),
              ledgerChunks,
            );
      let checked: (readonly OmissionCheckOmission[])[];
      try {
        checked = await mapWithBoundedConcurrency(
          slices,
          omissionCheckConcurrency,
          async (slice) => {
            const checkResponse = await adapter.execute({
              contextSnapshotId: context.id,
              model: context.modelConfiguration.critic,
              systemPrompt: omissionCheckSystemPromptFor(promptVersion),
              input: JSON.parse(JSON.stringify(slice)) as JsonObject,
              outputSchema: omissionCheckOutputSchema,
              outputName: "omission_check",
              maxOutputTokens: criticOutputBudget(context.modelConfiguration.critic),
              dataPolicy: deps.dataPolicy(deps.criticCompany),
              ...(signal === undefined ? {} : { signal }),
            });
            billed = addBilledUsage(billed, {
              usage: checkResponse.usage,
              cost: checkResponse.cost,
            });
            return omissionsTheCvLacks(parseOmissionCheck(checkResponse.output, slice), artifact);
          },
        );
      } catch (error) {
        throw withBill(error);
      }
      let response: ModelResponse<JsonObject>;
      try {
        response = await adapter.execute(request);
      } catch (error) {
        throw withBill(error);
      }
      let critique: Critique;
      try {
        // A critique that judged no coverage still returns the shared format's empty list.
        const { coverageJudgements: _unrequested, ...findingsOnly } = response.output;
        const output = judgesCoverage ? response.output : findingsOnly;
        critique = withResolvableFindingTargets(
          parseCritique(output, judgement.instructionsVersion),
          artifact,
          context,
        );
      } catch (error) {
        throw withBill(invalidCritiqueError(response, error));
      }
      const first = slices[0];
      if (first === undefined || billed === undefined) {
        const execution = responseExecution(response, critique);
        return billed === undefined ? execution : withBilledCall(execution, billed);
      }
      // The check owns the omission review of a run that makes it: its findings replace any the
      // critique still reports with that code, and the blocking cap applies to the merged list.
      const omissions = omissionCheckFindings(
        mergeOmissionChecks(
          criticRanksOmissions(promptVersion)
            ? [rankOmissionChecks(slices, checked, context.requirements ?? [])]
            : checked,
        ),
        first.themes,
        entries === undefined ? undefined : (text) => entryStatedBy(text, entries),
        entries === undefined
          ? undefined
          : (entryId) => entries.some(({ id, cut }) => id === entryId && cut === true),
      );
      const merged: Critique = {
        ...critique,
        findings: capBlockingOmissions(
          [...critique.findings.filter(({ code }) => !isOmissionFindingCode(code)), ...omissions],
          blockingOmissionCheckFindings(promptVersion),
        ),
      };
      return withBilledCall(responseExecution(response, merged), billed);
    },
  };
}
