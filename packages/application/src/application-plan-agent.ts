import type { ContextSnapshot } from "@draft-loop/domain";
import type {
  AgentExecution,
  ApplicationPlanner,
  ApplicationPlanRequest,
} from "@draft-loop/orchestrator";
import {
  addBilledUsage,
  type JsonObject,
  type ModelRequest,
  type ModelResponse,
  ProviderAdapterError,
  type ProviderValidationDiagnostic,
} from "@draft-loop/providers";
import {
  type ApplicationPlan,
  type ApplicationPlanReview,
  type ApplicationPlanState,
  applicationPlanJsonSchema,
  applicationPlanJsonSchemaForReferences,
  applicationPlanReviewJsonSchema,
  applicationPlanReviewSchema,
  applicationPlanSchema,
  validateApplicationPlan,
  validateApplicationPlanReview,
} from "@draft-loop/schemas/application-plan";
import {
  applicationPlanReviewSystemPrompt,
  applicationPlanRevisionSystemPrompt,
  applicationPlanSystemPrompt,
} from "./application-plan-prompts.js";
import {
  normalizeApplicationPlanOutput,
  normalizeApplicationPlanReviewOutput,
  planReviewDiagnostics,
} from "./application-plan-review-output.js";
import { planCvSelection, planSelectionInstructions } from "./application-plan-selection-input.js";
import {
  authorPromptPlansFromSelection,
  authorPromptSupportsApplicationPlan,
} from "./author-adjudication.js";
import { createAuthorEvidenceAliases } from "./author-evidence-aliases.js";
import {
  authorPromptCacheLifetime,
  authorRunOutputSchemas,
  authorRunPrefix,
  runStableInputMembers,
} from "./author-run-prefix.js";
import { guardCallCost } from "./call-cost-guard.js";
import {
  criticRunOutputSchemas,
  criticRunPrefix,
  criticStableInputMembers,
} from "./critic-run-prefix.js";
import { assertFirstDraftAffordable } from "./first-draft-budget.js";
import type { PreferredRequirementEvidence } from "./requirement-achievement-plan.js";
import { responseExecution, withBilledCall } from "./response-execution.js";
import { type RecordCallEvidence, reportCallEvidence } from "./run-call-evidence.js";
import { forecastRunCost, type RunCostForecast } from "./run-cost-forecast.js";
import type { CvSelectionBill, RunCvSelectionHook } from "./run-cv-selection.js";
import { criticOutputBudget } from "./run-model-profiles.js";
import { writingLoopEnabled } from "./writing-loop/setting.js";
import {
  writerRunOutputSchemas,
  writerRunPrefix,
  writerStableInputMembers,
} from "./writing-loop/writer-brief.js";

/**
 * The output cap of a plan call made without a model profile. The plan itself is short, about
 * 1,200 tokens, but a writer that thinks before it answers spent up to 3,000 more: at 4,096 one
 * call in five stopped at the cap on a large evidence set (#3390). A selected model profile fixes
 * the request budget instead, since profile-aware adapters reject any other value.
 */
export const planOutputTokens = 16_384;

export interface ProviderApplicationPlannerDependencies {
  readonly promptContext: ContextSnapshot;
  readonly dataPolicy: (company: string) => ModelRequest<JsonObject>["dataPolicy"];
  readonly createAdapter: (
    company: string,
    modelId: string,
    role: "author" | "critic",
  ) => Promise<{
    readonly execute: (request: ModelRequest<JsonObject>) => Promise<ModelResponse<JsonObject>>;
  }>;
  readonly author: { readonly company: string; readonly modelId: string };
  readonly critic: { readonly company: string; readonly modelId: string };
  /** Build the user-facing error raised when no candidate evidence was retrieved. */
  readonly userError: (message: string) => Error;
  /** Keeps the plan in run history; a failure is dropped and never fails the run. */
  readonly record?: (runId: string, state: ApplicationPlanState) => Promise<void>;
  /** Records which evidence each plan call was sent, as references (#3386). */
  readonly recordCallEvidence?: RecordCallEvidence | undefined;
  /** The map's candidates per requirement, so the plan call shares the drafting prefix (#2983). */
  readonly preferredEvidence?: () => Promise<PreferredRequirementEvidence | undefined>;
  /** The map's candidates for the critic's review, so it shares the critiques' prefix (#2983). */
  readonly criticMapEvidence?: () => Promise<PreferredRequirementEvidence | undefined>;
  /** Selects from the profile's ledger before the plan (#3543); absent selects nothing. */
  readonly cvSelection?: RunCvSelectionHook | undefined;
  /** Receives the run's cost forecast before its first paid call (#4138); absent makes none. */
  readonly recordCostForecast?: ((forecast: RunCostForecast) => void) | undefined;
}

/** Whether runs recorded on this author prompt version plan; unknown versions do not. */
export function runPlansApplication(context: Pick<ContextSnapshot, "modelConfiguration">): boolean {
  try {
    return authorPromptSupportsApplicationPlan(
      context.modelConfiguration.author.promptTemplateVersion,
    );
  } catch {
    return false;
  }
}

function invalidPlan(
  response: ModelResponse<JsonObject>,
  message: string,
  diagnostics: readonly ProviderValidationDiagnostic[] = [],
): ProviderAdapterError {
  return new ProviderAdapterError(response.provider, "invalid-response", message, {
    retryable: true,
    ...(diagnostics.length === 0 ? {} : { diagnostics }),
    ...(response.providerRequestId === null ? {} : { requestId: response.providerRequestId }),
    // The provider billed the response even though it is rejected here (#1967).
    billed: { usage: response.usage, cost: response.cost },
  });
}

/**
 * The provider-backed plan step: the author model plans and revises, the critic model reviews.
 * Evidence is sent under short aliases and mapped back, and a plan that cites an id the request
 * does not hold, or that leads with a gap, is rejected as an invalid response.
 */
export function createProviderApplicationPlanner(
  deps: ProviderApplicationPlannerDependencies,
): ApplicationPlanner {
  // The author's plan calls lead with the prefix of whichever step writes the CV (#4188).
  const writer = writingLoopEnabled()
    ? {
        prefix: writerRunPrefix,
        stableInputMembers: writerStableInputMembers,
        outputSchemas: writerRunOutputSchemas,
      }
    : {
        prefix: authorRunPrefix,
        stableInputMembers: runStableInputMembers,
        outputSchemas: authorRunOutputSchemas,
      };
  /** One plan call's request, built without sending it. */
  const buildCall = (
    role: "author" | "critic",
    request: ApplicationPlanRequest,
    systemPrompt: string,
    extraInput: Record<string, unknown>,
    outputSchema: (aliases: readonly string[]) => JsonObject,
    outputName: string,
    mapEvidence: PreferredRequirementEvidence | undefined,
  ) => {
    const retrievedEvidence = request.retrievedEvidence ?? [];
    if (retrievedEvidence.length === 0) {
      throw deps.userError("Planning requires retrieved candidate evidence.");
    }
    const identity = role === "author" ? deps.author : deps.critic;
    const model = request.context.modelConfiguration[role];
    const callInput = { runId: request.runId, executionId: request.executionId, ...extraInput };
    // The author's plan calls lead with the drafting calls' run prefix and the critic's review
    // leads with the critiques' run prefix, each with its own instructions after it, so every
    // call of a role shares one cached prefix across the run. The author's calls send evidence
    // under short aliases and map them back; the critic's calls use the ids the critiques use,
    // so the review and the critiques share one cached prefix.
    const aliases =
      role === "author"
        ? createAuthorEvidenceAliases(retrievedEvidence.map(({ id }) => id))
        : undefined;
    const toModel = (input: object) => {
      const json = JSON.parse(JSON.stringify(input)) as JsonObject;
      return aliases === undefined ? json : aliases.toModel(json);
    };
    const prefix =
      role === "author"
        ? writer.prefix(request.context, deps.promptContext, retrievedEvidence, mapEvidence)
        : criticRunPrefix(
            request.context,
            deps.promptContext,
            retrievedEvidence,
            true,
            mapEvidence,
          );
    const aliasNames = aliases?.aliases ?? [];
    const modelRequest: ModelRequest<JsonObject> = {
      contextSnapshotId: request.context.id,
      model,
      systemPrompt: `${prefix.systemPrompt}\n\n${systemPrompt}`,
      promptCache: {
        systemPrompt: prefix.systemPrompt,
        callInstructions: systemPrompt,
        stableInputMembers:
          role === "author" ? writer.stableInputMembers : criticStableInputMembers,
        outputSchemas:
          role === "author"
            ? writer.outputSchemas(request.context, aliasNames)
            : criticRunOutputSchemas(
                request.context.modelConfiguration.critic.promptTemplateVersion,
              ),
        ...(role === "author" ? { lifetime: authorPromptCacheLifetime } : {}),
      },
      input: toModel({ ...prefix.input, ...callInput }),
      outputSchema: outputSchema(aliasNames),
      outputName,
      maxOutputTokens: model.profile?.runtime.maxOutputTokens ?? planOutputTokens,
      dataPolicy: deps.dataPolicy(identity.company),
      ...(request.signal === undefined ? {} : { signal: request.signal }),
    };
    return { modelRequest, aliases, retrievedEvidence };
  };

  const call = async (
    role: "author" | "critic",
    request: ApplicationPlanRequest,
    systemPrompt: string,
    extraInput: Record<string, unknown>,
    outputSchema: (aliases: readonly string[]) => JsonObject,
    outputName: string,
  ) => {
    if ((request.retrievedEvidence ?? []).length === 0) {
      throw deps.userError("Planning requires retrieved candidate evidence.");
    }
    const identity = role === "author" ? deps.author : deps.critic;
    const adapter = guardCallCost(
      await deps.createAdapter(identity.company, identity.modelId, role),
      request.remainingCostUsd,
    );
    const { modelRequest, aliases, retrievedEvidence } = buildCall(
      role,
      request,
      systemPrompt,
      extraInput,
      outputSchema,
      outputName,
      await (role === "author" ? deps.preferredEvidence?.() : deps.criticMapEvidence?.()),
    );
    await reportCallEvidence(deps.recordCallEvidence, {
      runId: request.runId,
      call: "plan",
      role,
      retrievedEvidence,
    });
    const response = await adapter.execute(modelRequest);
    return {
      response,
      output: aliases === undefined ? response.output : aliases.fromModel(response.output),
      retrievedEvidence,
    };
  };

  const references = (request: ApplicationPlanRequest) => ({
    evidenceChunkIds: (request.retrievedEvidence ?? []).map(({ id }) => id),
    requirementIds: request.context.requirements.map(({ id }) => id),
  });
  const planSchema = (request: ApplicationPlanRequest) => (aliases: readonly string[]) =>
    applicationPlanJsonSchemaForReferences(applicationPlanJsonSchema, {
      evidenceChunkIds: aliases,
      requirementIds: references(request).requirementIds,
    }) as JsonObject;

  /** The plan, or the content-free diagnostics of the checks it failed. */
  const checkPlan = (
    output: JsonObject,
    request: ApplicationPlanRequest,
  ):
    | { readonly plan: ApplicationPlan }
    | { readonly message: string; readonly diagnostics: ProviderValidationDiagnostic[] } => {
    const parsed = applicationPlanSchema.safeParse(normalizeApplicationPlanOutput(output));
    if (!parsed.success) {
      return {
        message: "The author returned an invalid plan.",
        diagnostics: planReviewDiagnostics(parsed.error.issues),
      };
    }
    const issues = validateApplicationPlan(parsed.data, references(request));
    if (issues.length > 0) {
      return {
        message: "The author returned a plan that cites unknown or unsupported items.",
        diagnostics: issues.slice(0, 10).map(({ code, path }) => ({ code, path })),
      };
    }
    return { plan: parsed.data };
  };
  const parsePlan = (
    response: ModelResponse<JsonObject>,
    output: JsonObject,
    request: ApplicationPlanRequest,
  ): ApplicationPlan => {
    const checked = checkPlan(output, request);
    if ("plan" in checked) return checked.plan;
    throw invalidPlan(response, checked.message, checked.diagnostics);
  };

  // The selection's grading call runs on the critic model, so its bill joins the plan review's
  // record, which is the critic's call of the plan step.
  const selectionBills = new Map<string, CvSelectionBill>();
  const select = async (request: ApplicationPlanRequest) => {
    const hook = deps.cvSelection;
    if (hook === undefined) return;
    let adapter: Awaited<ReturnType<typeof deps.createAdapter>>;
    try {
      adapter = guardCallCost(
        await deps.createAdapter(deps.critic.company, deps.critic.modelId, "critic"),
        request.remainingCostUsd,
      );
    } catch {
      // The plan's own critic call reports an unusable critic; the selection never fails the run.
      return;
    }
    const model = request.context.modelConfiguration.critic;
    const bill = await hook.select(
      request.runId,
      (gradeCall) =>
        adapter.execute({
          contextSnapshotId: request.context.id,
          model,
          ...gradeCall,
          maxOutputTokens: criticOutputBudget(model),
          dataPolicy: deps.dataPolicy(deps.critic.company),
          ...(request.signal === undefined ? {} : { signal: request.signal }),
        }),
      request.signal,
    );
    if (bill !== undefined) selectionBills.set(request.runId, bill);
  };
  const withSelectionBill = <T>(runId: string, execution: AgentExecution<T>): AgentExecution<T> => {
    const bill = selectionBills.get(runId);
    if (bill === undefined) return execution;
    selectionBills.delete(runId);
    return withBilledCall(execution, bill);
  };
  /**
   * The request with the selection's settled spend taken off what the run may still spend
   * (#3787): the run's total does not hold it until the plan review records it, so without this
   * the plan and its review were each priced against a remainder the selection already spent.
   */
  const afterSelection = <Request extends ApplicationPlanRequest>(request: Request): Request => {
    const spent = selectionBills.get(request.runId)?.cost.estimatedUsd ?? 0;
    return request.remainingCostUsd === undefined || spent === 0
      ? request
      : { ...request, remainingCostUsd: request.remainingCostUsd - spent };
  };
  /**
   * A failed plan or review call carries the selection's bill, once, so the run counts it even
   * when the call that would have recorded it never succeeds (#3787).
   */
  const withSelectionBillOnFailure = (runId: string, error: unknown): unknown => {
    const bill = selectionBills.get(runId);
    if (bill === undefined || typeof error !== "object" || error === null) return error;
    try {
      const earlier = (error as { readonly billed?: CvSelectionBill }).billed;
      Object.assign(error, { billed: addBilledUsage(earlier, bill) });
      selectionBills.delete(runId);
    } catch {
      // A frozen error keeps the bill for the review's record instead.
    }
    return error;
  };

  /**
   * The selection as the plan calls read it (#3792), with the instructions that state it; nothing
   * on an author version that does not state it, or for a run without a selection.
   */
  const selectionPlan = (request: ApplicationPlanRequest) => {
    let stated = false;
    try {
      stated = authorPromptPlansFromSelection(
        request.context.modelConfiguration.author.promptTemplateVersion,
      );
    } catch {
      stated = false;
    }
    const source = stated ? deps.cvSelection?.forPlan?.(request.runId) : undefined;
    const view =
      source === undefined
        ? undefined
        : planCvSelection(source, request.retrievedEvidence ?? [], request.context.requirements);
    return view === undefined
      ? { instructions: "", input: {} }
      : { instructions: planSelectionInstructions, input: { selectionPlan: view } };
  };

  /**
   * Stops the run before anything is paid when its limit cannot reach a first draft (#4121). The
   * evidence map is left out of the estimate, since asking for it can start a paid grading call.
   * The same two requests give the run's cost forecast (#4138).
   */
  const checkFirstDraftFits = (request: ApplicationPlanRequest): void => {
    const { remainingCostUsd } = request;
    if (remainingCostUsd === undefined && deps.recordCostForecast === undefined) return;
    const planCall = buildCall(
      "author",
      request,
      applicationPlanSystemPrompt,
      {},
      planSchema(request),
      "application_plan",
      undefined,
    );
    const reviewCall = buildCall(
      "critic",
      request,
      applicationPlanReviewSystemPrompt,
      {},
      () => applicationPlanReviewJsonSchema as JsonObject,
      "application_plan_review",
      undefined,
    );
    if (remainingCostUsd !== undefined) {
      assertFirstDraftAffordable(planCall.modelRequest, reviewCall.modelRequest, remainingCostUsd);
    }
    const forecast = forecastRunCost(planCall.modelRequest, reviewCall.modelRequest);
    if (forecast !== undefined) deps.recordCostForecast?.(forecast);
  };

  const reviewPlan = async (
    request: ApplicationPlanRequest & { readonly plan: ApplicationPlan },
  ): Promise<AgentExecution<ApplicationPlanReview>> => {
    const { response, output } = await call(
      "critic",
      afterSelection(request),
      applicationPlanReviewSystemPrompt,
      { applicationPlan: request.plan },
      () => applicationPlanReviewJsonSchema as JsonObject,
      "application_plan_review",
    );
    const parsed = applicationPlanReviewSchema.safeParse(
      normalizeApplicationPlanReviewOutput(output, request.plan),
    );
    if (!parsed.success) {
      throw invalidPlan(
        response,
        "The critic returned an invalid plan review.",
        planReviewDiagnostics(parsed.error.issues),
      );
    }
    const issues = validateApplicationPlanReview(parsed.data, request.plan);
    if (issues.length > 0) {
      throw invalidPlan(
        response,
        "The critic returned an invalid plan review.",
        issues.map(({ code, path }) => ({ code, path })),
      );
    }
    return withSelectionBill(
      request.runId,
      responseExecution<ApplicationPlanReview>(response, parsed.data),
    );
  };

  return {
    applies: runPlansApplication,
    plan: async (request) => {
      checkFirstDraftFits(request);
      await select(request);
      try {
        const selected = selectionPlan(request);
        const { response, output } = await call(
          "author",
          afterSelection(request),
          `${applicationPlanSystemPrompt}${selected.instructions}`,
          selected.input,
          planSchema(request),
          "application_plan",
        );
        return responseExecution(response, parsePlan(response, output, request));
      } catch (error) {
        throw withSelectionBillOnFailure(request.runId, error);
      }
    },
    review: async (request) => {
      try {
        return await reviewPlan(request);
      } catch (error) {
        throw withSelectionBillOnFailure(request.runId, error);
      }
    },
    revise: async (request) => {
      const { response, output } = await call(
        "author",
        request,
        `${applicationPlanRevisionSystemPrompt}${selectionPlan(request).instructions}`,
        {
          applicationPlan: request.plan,
          planReview: request.review,
          ...selectionPlan(request).input,
        },
        planSchema(request),
        "application_plan",
      );
      const checked = checkPlan(output, request);
      if ("plan" in checked) return responseExecution(response, checked.plan);
      // The plan is guidance: a revision that breaks its limits keeps the reviewed plan and
      // records which checks failed, instead of ending the run (r4, 2026-10-30).
      return {
        ...responseExecution(response, request.plan),
        rejectedDiagnostics: checked.diagnostics,
      };
    },
    ...(deps.record === undefined ? {} : { record: deps.record }),
  };
}
