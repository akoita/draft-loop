import type { ApplicationService, ModelProfileReferences } from "@draft-loop/application";
import { choosableModelProfileEfforts } from "@draft-loop/application/model-profile-catalog";
import type { RunCreditEstimateInput } from "@draft-loop/application/run-credit-estimate";
import {
  forecastRunStart,
  type RunStartForecast,
  type RunStartForecastRequest,
} from "@draft-loop/application/run-start-forecast";
import { type WriterRecallNote, writerRecallNote } from "@draft-loop/domain/writer-recall-record";
import { creditPackIds, planCatalog, resolveEntitlements } from "@draft-loop/schemas/entitlements";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import type { AgentSpendGate } from "./agent-spend-gate.js";
import { creditUsage, creditWarningPercent } from "./credit-usage.js";
import { EntitlementRefusedError, type TenantEntitlementsFor } from "./entitlement-gate.js";
import { apiError, apiErrorSchema } from "./errors.js";
import { type PaymentCheckoutPort, sellsPacksTo } from "./payment-checkout.js";
import { priceRun } from "./run-pricing.js";

/** The model tiers, as the credit estimate prices them. */
const modelTiers = [
  "premium",
  "standard",
  "economy",
] as const satisfies readonly RunCreditEstimateInput["authorTier"][];
const tierSchema = z.enum(modelTiers);

const memberCreditsSchema = z
  .object({
    organisationId: z.string(),
    planId: z.string(),
    entitlements: z
      .object({
        modelTiers: z.array(tierSchema).describe("The model tiers a run may use."),
        runsPerDay: z.number().int().nullable().describe("Runs per UTC day; null is unlimited."),
        concurrentRuns: z.number().int().nullable().describe("Runs in flight; null is unlimited."),
        modelCallsPerDay: z
          .number()
          .int()
          .nullable()
          .describe(
            "Model calls outside runs per UTC day (interview turns, drafts, profile derivations); null is unlimited.",
          ),
        seats: z
          .number()
          .int()
          .nullable()
          .describe("Members, invited and active; null is unlimited."),
        candidateRecords: z.number().int().nullable().describe("Records; null is unlimited."),
      })
      .describe("What a member needs of the plan; a null limit is unlimited."),
    periodStart: z
      .string()
      .nullable()
      .describe("The UTC date the credit period began, YYYY-MM-DD."),
    periodEnd: z.string().nullable().describe("The UTC date the period ends, exclusive."),
    unlimited: z.boolean().describe("An unlimited plan: nothing is refused for credits."),
    allowance: z.number().int().nullable().describe("The period's credits; null when unlimited."),
    used: z
      .number()
      .int()
      .describe(
        "Credits of the period's allowance that finished runs settled plus the part of `reserved` taken from it. Operator grants are not counted.",
      ),
    reserved: z
      .number()
      .int()
      .describe("Credits held by runs in flight, from the allowance and from grants."),
    grantsRemaining: z.number().int().describe("Credits left in operator grants."),
    remaining: z
      .number()
      .int()
      .nullable()
      .describe("What a new run can still draw on, allowance and grants; null when unlimited."),
    warning: z
      .boolean()
      .describe(
        `True once \`remaining\`, grants included, is at most the last ${100 - creditWarningPercent}% of \`allowance\`.`,
      ),
    creditPacks: z
      .array(
        z.object({
          id: z.enum(creditPackIds),
          credits: z.number().int(),
          priceEurCents: z.number().int().describe("The price in euro cents, tax included."),
        }),
      )
      .describe(
        "The credit packs this service sells now, bought through `POST /v1/organisation/credit-purchases`; empty when it sells none.",
      ),
  })
  .meta({ id: "MemberCredits" });

/** A model profile as `id@version`, or `id@version:level` for a chosen reasoning level. */
const profileQuery = z
  .string()
  .regex(
    new RegExp(
      `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}@[1-9][0-9]{0,5}(:(${choosableModelProfileEfforts.join("|")}))?$`,
      "u",
    ),
    "must be id@version or id@version:level",
  )
  .optional();

/** Reads a reference the pattern above has accepted. */
function profileReference(text: string): ModelProfileReferences["author"] {
  const [id = "", rest = ""] = text.split("@");
  const [version, level] = rest.split(":");
  const effort = choosableModelProfileEfforts.find((choice) => choice === level);
  return { id, version: Number(version), ...(effort === undefined ? {} : { effort }) };
}

const estimateQuery = z.strictObject({
  applicationId: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u, "must be a safe identifier")
    .optional()
    .describe("Price a run on this application, whose own model pair applies."),
  author: profileQuery.describe("The author profile the start will name, with `critic`."),
  critic: profileQuery.describe("The critic profile the start will name, with `author`."),
});

/** The pair a start would name; both sides or neither, since a start names both. */
function namedPair({
  author,
  critic,
}: z.infer<typeof estimateQuery>): ModelProfileReferences | undefined {
  return author === undefined || critic === undefined
    ? undefined
    : { author: profileReference(author), critic: profileReference(critic) };
}

const estimateParams = z.strictObject({
  workspaceId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u, "must be a safe identifier"),
});

const runEstimateSchema = z
  .object({
    credits: z.number().int().describe("The most credits a run can need; reserved when it starts."),
    estimateVersion: z.number().int().describe("The version of the estimate rule."),
    basis: z.object({
      base: z.number().int(),
      premium: z.boolean(),
      highReasoning: z
        .boolean()
        .describe("Whether a role runs at a high, extra high or max reasoning level (rule v2)."),
      roundBlocks: z.number().int(),
    }),
    maxRounds: z.number().int().describe("The workspace's round limit the estimate assumes."),
    authorTier: tierSchema,
    criticTier: tierSchema,
    plan: z
      .object({
        allowed: z.boolean(),
        code: z
          .enum(["plan_required", "model_tier_not_in_plan"])
          .nullable()
          .describe("The refusal the run start would answer for the plan, else null."),
        role: z.enum(["author", "critic"]).optional(),
        tier: tierSchema.optional(),
      })
      .optional()
      .describe("Sign-in mode, for a member: whether the plan allows these tiers."),
    runsToday: z
      .object({
        used: z.number().int().describe("Runs started since UTC midnight and not refunded."),
        limit: z
          .number()
          .int()
          .nullable()
          .describe("The plan's runs per UTC day; null is unlimited."),
        resetsAt: z.string().describe("The next UTC midnight, when the count starts again."),
      })
      .optional()
      .describe(
        "Sign-in mode, for a member: the day's runs against the plan's daily limit (#3126).",
      ),
    writerRecall: z
      .object({
        authorModelId: z.string(),
        criticModelId: z.string().describe("The critic of the evaluated configuration."),
        rounds: z.number().int().describe("The rounds the evaluated run completed."),
        authorPromptVersion: z.string().optional(),
        criticPromptVersion: z.string().optional(),
        date: z.string().describe("The day the draft was scored, YYYY-MM-DD."),
        recalled: z.number().int(),
        total: z.number().int(),
        recallPercent: z.number().int(),
        barPercent: z.number().int(),
        differs: z
          .array(z.enum(["critic", "rounds"]))
          .describe("How this run's configuration differs from the evaluated one."),
        alternativeAuthorModelIds: z
          .array(z.string())
          .describe("Writer models whose own recorded evaluation meets the bar; often none."),
      })
      .optional()
      .describe(
        "Present when the writer scored below the recall bar in a recorded evaluation (#3388). A recorded result, not a prediction; it refuses nothing.",
      ),
    forecast: z
      .object({
        revisionLikely: z
          .boolean()
          .describe(
            "False when the run's cost limit probably pays for one draft and its check, with no revision.",
          ),
        lowUsd: z
          .number()
          .optional()
          .describe("Owner-token mode: a first draft at its usual cost."),
        highUsd: z
          .number()
          .optional()
          .describe("Owner-token mode: every round at the high estimate, at most the run's limit."),
      })
      .optional()
      .describe(
        "What the run will probably need, from the evidence it would send in full; absent when that is not known. It changes no price and refuses nothing.",
      ),
    careerProfile: z
      .object({
        version: z.number().int(),
        used: z
          .boolean()
          .describe(
            "False when it was read from a knowledge base that is no longer selected; the run then uses no profile.",
          ),
        newSourceCount: z.number().int(),
        changedSourceCount: z.number().int(),
        removedSourceCount: z.number().int(),
      })
      .optional()
      .describe(
        "The newest reviewed career profile, which a start that names none uses, with what changed in the career evidence since it was read; absent when none is reviewed. It refuses nothing.",
      ),
    balance: z
      .object({
        unlimited: z.boolean(),
        remaining: z.number().int().nullable(),
        sufficient: z
          .boolean()
          .describe("Whether `remaining` covers `credits`; false answers 402 at run start."),
      })
      .optional()
      .describe("Sign-in mode, for a member."),
    agentSpend: z
      .object({
        monthlyCapUsd: z.number(),
        spentThisMonthUsd: z
          .number()
          .describe("What the token or connection reserved this UTC month."),
        remainingUsd: z.number(),
        runReservesUsd: z
          .number()
          .describe("What one run reserves against the cap: the workspace's per-run cost limit."),
        draftReservesUsd: z
          .number()
          .describe("What one cover letter or set of interview questions reserves: its cost cap."),
      })
      .optional()
      .describe("For an agent token with runs:start: its monthly spend cap (#2599)."),
  })
  .meta({ id: "RunEstimate" });

export interface MemberCreditsRoutesOptions {
  readonly entitlementsFor: TenantEntitlementsFor;
  /** Sign-in mode. Owner-token mode has no organisation to hold a plan: the route answers 404. */
  readonly signIn: boolean;
  /**
   * The deployment's payment provider (#2711): packs are listed only to an organisation it
   * sells to, and to none without one.
   */
  readonly payments?: Pick<PaymentCheckoutPort, "sellsTo"> | undefined;
  readonly now?: () => Date;
}

/**
 * A member reads the organisation's plan, limits and credits (ADR 0011, D13). Sign-in mode only:
 * in owner-token mode the route is documented but answers 404, like any route that is not served,
 * since its tenant has no organisation to hold a plan. Any role may read it.
 */
export function registerMemberCreditsRoute(
  parent: FastifyInstance,
  options: MemberCreditsRoutesOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  const now = options.now ?? (() => new Date());

  app.get(
    "/v1/organisation/credits",
    {
      schema: {
        summary: "Read the organisation's plan, limits and credit balance",
        description: `Any signed-in member may read it. \`used\` counts the period's allowance that finished runs settled and the part of \`reserved\` taken from it, so a started run counts at once. \`warning\` is true once \`remaining\`, grants included, is at most the last ${100 - creditWarningPercent}% of \`allowance\`, so it is the allowance's ${creditWarningPercent}% used only when no grant is left beyond it; it is never true on an unlimited plan or a zero allowance. An organisation with no plan answers 403 \`plan_required\`. Owner-token mode has no organisations: the route answers 404 there.`,
        response: { 200: memberCreditsSchema, 403: apiErrorSchema, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const { caller } = request;
      if (!options.signIn || caller?.kind !== "member") {
        return reply.code(404).send(apiError("not_found", "No such route."));
      }
      const tenant = options.entitlementsFor(caller.tenantId);
      const assignment = await tenant.assignment();
      if (assignment === undefined) {
        return reply
          .code(403)
          .send(
            apiError(
              "plan_required",
              "The organisation has no plan yet; the operator assigns one.",
            ),
          );
      }
      const entitlements = resolveEntitlements(assignment.planId, assignment.overrides, {
        seats: assignment.seats ?? undefined,
      });
      const balance = await tenant.ledger.balance(now());
      const { used, warning } = creditUsage(balance);
      return {
        organisationId: caller.tenantId,
        planId: assignment.planId,
        entitlements: {
          modelTiers: [...entitlements.modelTiers],
          runsPerDay: entitlements.runsPerDay,
          concurrentRuns: entitlements.concurrentRuns,
          modelCallsPerDay: entitlements.modelCallsPerDay,
          seats: entitlements.seats,
          candidateRecords: entitlements.candidateRecords,
        },
        periodStart: balance.periodStart,
        periodEnd: balance.periodEnd,
        unlimited: balance.unlimited,
        allowance: balance.unlimited ? null : balance.allowance,
        used,
        reserved: balance.reserved,
        grantsRemaining: balance.grantsRemaining,
        remaining: balance.unlimited ? null : balance.remaining,
        warning,
        creditPacks: sellsPacksTo(options.payments, caller.tenantId)
          ? planCatalog.creditPacks.map(({ id, credits, priceEurCents }) => ({
              id,
              credits,
              priceEurCents,
            }))
          : [],
      };
    },
  );
}

export interface RunEstimateRoutesOptions {
  readonly service: Pick<
    ApplicationService,
    "readWorkspace" | "getApplication" | "previewEvidenceMode" | "getRunStartProfileState"
  >;
  readonly workspaceRoot: (workspaceId: string) => string;
  /** Sign-in mode only: adds the plan and balance fields for a member. */
  readonly entitlementsFor?: TenantEntitlementsFor;
  /** Adds what an agent token with `runs:start` may still spend this month (#2599). */
  readonly agentSpend?: AgentSpendGate;
  readonly now?: () => Date;
}

/**
 * The credits a run on the workspace's current settings would reserve, priced by the same
 * function as the run-start gate (`priceRun`). The estimate is pure, so it is served in both
 * authentication modes; only a signed-in member also gets the plan and balance fields.
 */
export function registerRunEstimateRoute(
  parent: FastifyInstance,
  options: RunEstimateRoutesOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  const { service, workspaceRoot, entitlementsFor } = options;
  const now = options.now ?? (() => new Date());

  app.get(
    "/v1/workspaces/:workspaceId/runs/estimate",
    {
      schema: {
        summary: "Estimate the credits a run on the workspace's settings would reserve",
        description:
          "Prices the workspace as it is now, the way starting a run does: the application's own model pair when `applicationId` names one with a pair, then the pair `author` and `critic` name, otherwise the workspace's configured models, at its round limit. Refuses nothing. In sign-in mode a member also gets `plan` (whether the plan allows the tiers, with the code and the role and tier the run start would refuse with), `runsToday` (the day's started runs against the plan's daily limit, and when it resets) and `balance` (whether `remaining` covers the estimate). `forecast` says whether the run's cost limit probably leaves room for a revision; in owner-token mode it also gives a likely cost range in US dollars. A model whose tier cannot be determined cannot be priced and answers 422 `model_tier_unknown`.",
        params: estimateParams,
        querystring: estimateQuery,
        response: { 200: runEstimateSchema, 404: apiErrorSchema, 422: apiErrorSchema },
      },
    },
    async (request) => {
      const root = workspaceRoot(request.params.workspaceId);
      const workspace = await service.readWorkspace(root);
      const pricing = await priceRun(service, {
        root,
        workspace,
        applicationId: request.query.applicationId,
        modelProfiles: namedPair(request.query),
      });
      if (pricing.status === "tier_unknown") {
        throw new EntitlementRefusedError({ code: "model_tier_unknown", role: pricing.role });
      }
      const { estimate, authorTier, criticTier } = pricing;
      const recall = writerRecallNote({
        authorModelId: pricing.authorModelId,
        criticModelId: pricing.criticModelId,
        rounds: workspace.maxRounds,
      });
      const [forecast, careerProfile] = await Promise.all([
        startForecast(
          service,
          { root, workspace, modelProfiles: pricing.modelProfiles },
          request.log,
        ),
        careerProfileView(service, root, request.log),
      ]);
      const metered = request.caller?.kind === "member" && entitlementsFor !== undefined;
      const view = {
        ...(forecast === undefined
          ? {}
          : { forecast: metered ? { revisionLikely: forecast.revisionLikely } : forecast }),
        ...(recall === undefined ? {} : { writerRecall: writerRecallView(recall) }),
        ...(careerProfile === undefined ? {} : { careerProfile }),
        credits: estimate.credits,
        estimateVersion: estimate.version,
        basis: estimate.basis,
        maxRounds: workspace.maxRounds,
        authorTier,
        criticTier,
      };
      if (request.agentToken !== undefined && options.agentSpend !== undefined) {
        const spend = await options.agentSpend.status(request, root);
        return spend === undefined ? view : { ...view, agentSpend: spend };
      }
      const { caller } = request;
      if (caller?.kind !== "member" || entitlementsFor === undefined) return view;

      const tenant = entitlementsFor(caller.tenantId);
      const entitlements = await tenant.entitlements();
      if (entitlements === undefined) {
        return { ...view, plan: { allowed: false, code: "plan_required" as const } };
      }
      const at = now();
      const balance = await tenant.ledger.balance(at);
      const runsToday = await dailyRuns(tenant, entitlements.runsPerDay, at);
      const refused = (
        [
          ["author", authorTier],
          ["critic", criticTier],
        ] as const
      ).find(([, tier]) => !entitlements.modelTiers.includes(tier));
      return {
        ...view,
        plan:
          refused === undefined
            ? { allowed: true, code: null }
            : {
                allowed: false,
                code: "model_tier_not_in_plan" as const,
                role: refused[0],
                tier: refused[1],
              },
        ...(runsToday === undefined ? {} : { runsToday }),
        balance: {
          unlimited: balance.unlimited,
          remaining: balance.unlimited ? null : balance.remaining,
          sufficient: balance.unlimited || balance.remaining >= estimate.credits,
        },
      };
    },
  );
}

/** How long the price waits for the forecast, which reads the evidence the run would send. */
const forecastWaitMs = 4_000;

/** The run's forecast, or undefined when it is unknown, failed or slow: the price comes anyway. */
async function startForecast(
  service: RunEstimateRoutesOptions["service"],
  request: RunStartForecastRequest,
  log: FastifyBaseLogger,
): Promise<RunStartForecast | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), forecastWaitMs);
  });
  const forecast = forecastRunStart(service, request).catch((error: unknown) => {
    log.warn({ err: { type: (error as Error).name } }, "run forecast could not be worked out");
    return undefined;
  });
  try {
    return await Promise.race([forecast, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The profile a start uses by default; a failed read leaves it out, since the price stands alone. */
async function careerProfileView(
  service: RunEstimateRoutesOptions["service"],
  root: string,
  log: FastifyBaseLogger,
) {
  try {
    const state = await service.getRunStartProfileState?.({ root });
    if (state === undefined) return undefined;
    const { profileId: _profileId, ...view } = state;
    return view;
  } catch (error) {
    log.warn({ err: { type: (error as Error).name } }, "run start profile could not be read");
    return undefined;
  }
}

/** The recorded evaluation as the estimate carries it: figures only, no reference identity. */
function writerRecallView(note: WriterRecallNote) {
  const { reference: _reference, ...record } = note.record;
  return {
    ...record,
    recallPercent: note.recallPercent,
    barPercent: note.barPercent,
    differs: [...note.differs],
    alternativeAuthorModelIds: [...note.alternativeAuthorModelIds],
  };
}

/** The day's started runs against the plan's limit, when the ledger can count them. */
async function dailyRuns(
  tenant: ReturnType<TenantEntitlementsFor>,
  limit: number | null,
  at: Date,
): Promise<{ used: number; limit: number | null; resetsAt: string } | undefined> {
  const count = tenant.ledger.reservationsSince;
  if (count === undefined) return undefined;
  const dayStart = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
  const used = await count(new Date(dayStart).toISOString());
  return { used, limit, resetsAt: new Date(dayStart + 86_400_000).toISOString() };
}
