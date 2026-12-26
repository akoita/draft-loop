import { randomUUID } from "node:crypto";
import type {
  ApplicationService,
  ModelProfileReferences,
  WorkspaceDescriptor,
} from "@draft-loop/application";
import type { RunSnapshot } from "@draft-loop/orchestrator";
import type {
  CreditBalance,
  CreditLedger,
  CreditRunCaps,
  ModelCallMeter,
  OrganisationPlans,
  PrepareCallMeter,
  SpendPool,
} from "@draft-loop/storage-postgres";
import type { FastifyBaseLogger } from "fastify";

import { logCreditCrossings } from "./credit-usage.js";
import { priceRun } from "./run-pricing.js";

/**
 * What the run-start gate reaches in one organisation: the entitlements of its current plan and
 * its credit ledger. `undefined` entitlements mean the organisation has no plan yet.
 */
export interface TenantEntitlements {
  readonly entitlements: OrganisationPlans["currentEntitlements"];
  /** The plan assignment, whose plan id a member's credit view names. */
  readonly assignment: OrganisationPlans["currentPlanAssignment"];
  readonly ledger: Pick<CreditLedger, "reserve" | "refund" | "balance"> &
    Partial<Pick<CreditLedger, "reservationsSince" | "reservationFor">>;
  /**
   * The deployment's monthly spend pool and its ceiling in US dollars (#2459), shared by every
   * organisation; absent when the deployment sets none.
   */
  readonly spendPool?: {
    readonly limitUsd: number;
    readonly pool: Pick<SpendPool, "reserve" | "close">;
  };
  /** The organisation's daily count of model calls outside runs (#2487); uncounted when absent. */
  readonly modelCalls?: Pick<ModelCallMeter, "take"> & Partial<Pick<ModelCallMeter, "used">>;
  /** The count of Prepare calls per credited application (#2680); uncounted when absent. */
  readonly prepareCalls?: Pick<PrepareCallMeter, "take">;
}

/** One organisation's entitlements and ledger, by organisation id. */
export type TenantEntitlementsFor = (tenantId: string) => TenantEntitlements;

/** Why the gate refused a run. Each carries only codes, a role, a tier and numbers. */
export type EntitlementRefusal =
  | { readonly code: "plan_required" }
  | { readonly code: "model_tier_unknown"; readonly role: "author" | "critic" }
  | {
      readonly code: "model_tier_not_in_plan";
      readonly role: "author" | "critic";
      readonly tier: string;
    }
  | {
      readonly code: "run_cap_reached";
      readonly cap: "concurrent" | "per_day";
      readonly limit: number;
    }
  | {
      readonly code: "credits_insufficient";
      readonly estimate: number;
      readonly remaining: number;
    }
  | { readonly code: "spend_pool_exhausted" }
  | {
      readonly code: "plan_limit_reached";
      readonly limit: "seats" | "candidateRecords";
      readonly value: number;
    };

/** The HTTP status each refusal answers with. */
export const entitlementRefusalStatus: Readonly<Record<EntitlementRefusal["code"], number>> = {
  plan_required: 403,
  model_tier_unknown: 422,
  model_tier_not_in_plan: 403,
  run_cap_reached: 429,
  credits_insufficient: 402,
  plan_limit_reached: 409,
  spend_pool_exhausted: 503,
};

/** A run start the organisation's plan or credit balance does not allow. */
export class EntitlementRefusedError extends Error {
  override readonly name = "EntitlementRefusedError";
  readonly refusal: EntitlementRefusal;

  constructor(refusal: EntitlementRefusal) {
    super(refusalMessage(refusal));
    this.refusal = refusal;
  }
}

function refusalMessage(refusal: EntitlementRefusal): string {
  switch (refusal.code) {
    case "plan_required":
      return "The organisation has no plan yet; the operator assigns one.";
    case "model_tier_unknown":
      return `The ${refusal.role} model's tier cannot be determined, so the run cannot be priced.`;
    case "model_tier_not_in_plan":
      return `The organisation's plan does not include the ${refusal.tier} tier for the ${refusal.role}.`;
    case "run_cap_reached":
      return refusal.cap === "concurrent"
        ? `The organisation already has ${refusal.limit} runs in flight, the most its plan allows.`
        : `The organisation has started ${refusal.limit} runs today, the most its plan allows per day.`;
    case "credits_insufficient":
      return `The run needs up to ${refusal.estimate} credits and the organisation has ${refusal.remaining} left.`;
    case "spend_pool_exhausted":
      return "The service's model budget for this month is used; new runs start again on the 1st.";
    case "plan_limit_reached":
      return refusal.limit === "seats"
        ? `The organisation already has ${refusal.value} members, the most its plan allows.`
        : `The organisation already has ${refusal.value} candidate records, the most its plan allows.`;
  }
}

export interface RunStartRequest {
  /** The organisation the run belongs to: the signed-in member's. */
  readonly tenantId: string;
  /** The driver's reference for the workspace, as the route resolved it. */
  readonly root: string;
  readonly workspace: WorkspaceDescriptor;
  readonly applicationId?: string | undefined;
  /** The begin request's own model profile pair, if it named one. */
  readonly modelProfiles?: ModelProfileReferences | undefined;
}

export interface EntitlementGateOptions {
  readonly service: Pick<ApplicationService, "getApplication">;
  readonly entitlementsFor: TenantEntitlementsFor;
  readonly now?: () => Date;
}

export interface EntitlementGate {
  /**
   * Checks the plan and reserves the run's credits, then runs `begin` with the run id the
   * reservation is for. A refusal throws `EntitlementRefusedError` before `begin` runs. If
   * `begin` throws, the reservation is refunded and the error is rethrown.
   *
   * Reserve-before-begin is the order on purpose. Credits and the plan's run caps are checked
   * and taken in one locked ledger transaction, so concurrent starts cannot overspend. Reserving
   * after `begin` would leave a saved run behind every refusal, which a client could resume or
   * which clutters its history; reserving first means a refusal saves nothing, and the only
   * reservation without a saved run is one whose `begin` failed, which is refunded here. The id
   * is chosen here (the application's `begin` takes it as `runId`) so the reservation is for the
   * run that is saved. A process that dies between the reservation and the save leaves one open
   * reservation that nothing here releases; a reconciliation sweep of open reservations with no
   * saved run is the remedy, not part of this gate.
   */
  readonly begin: <Result extends Pick<RunSnapshot, "runId">>(
    request: RunStartRequest,
    log: FastifyBaseLogger,
    begin: (runId: string) => Promise<Result>,
  ) => Promise<Result>;
}

/** Returns a run's credits; a failure is logged, since the caller is already failing the start. */
async function refundCredits(
  tenant: TenantEntitlements,
  runId: string,
  at: Date,
  log: FastifyBaseLogger,
): Promise<void> {
  try {
    await tenant.ledger.refund({ runId, now: at });
  } catch (refundError) {
    log.error(
      { runId, err: { type: (refundError as Error).name } },
      "credit refund failed after a run could not begin",
    );
  }
}

/** Logs once when a reservation takes the month's committed spend past 80% of the pool. */
function logSpendPoolCrossing(
  log: FastifyBaseLogger,
  limitUsd: number,
  beforeUsd: number,
  afterUsd: number,
): void {
  const threshold = limitUsd * 0.8;
  if (beforeUsd < threshold && afterUsd >= threshold) {
    log.warn({ event: "spend_pool_warning", limitUsd }, "spend pool 80% used");
  }
}

/** Credits, and a share of the spend pool, held for one run or one extra round of it. */
export interface CreditHold {
  /** The balance around the reservation; null when it already existed, so nothing is told twice. */
  readonly balances: { readonly before: CreditBalance; readonly after: CreditBalance } | null;
  /** Returns the credits and the pool's share when what they were held for could not begin. */
  readonly release: () => Promise<void>;
}

export interface CreditHoldRequest {
  readonly tenant: TenantEntitlements;
  /** A new id: the run's own, or one of its extra rounds'. */
  readonly reservationId: string;
  readonly credits: number;
  readonly estimateVersion: number;
  /** The most it may cost; undefined holds the whole pool. */
  readonly usd: number | undefined;
  readonly caps: CreditRunCaps;
  readonly now: () => Date;
  readonly log: FastifyBaseLogger;
}

/** Holds the credits and the pool's share, or throws the refusal with nothing held. */
export async function holdCredits(request: CreditHoldRequest): Promise<CreditHold> {
  const { tenant, reservationId: runId, credits, estimateVersion, caps, now, log } = request;
  const reserved = await tenant.ledger.reserve({
    runId,
    credits,
    estimateVersion,
    now: now(),
    caps,
  });
  if (reserved.refused === "run_cap") {
    throw new EntitlementRefusedError({
      code: "run_cap_reached",
      cap: reserved.cap,
      limit: reserved.limit,
    });
  }
  if (reserved.refused === "insufficient") {
    throw new EntitlementRefusedError({
      code: "credits_insufficient",
      estimate: credits,
      remaining: reserved.balance.remaining,
    });
  }

  const { spendPool } = tenant;
  if (spendPool !== undefined) {
    const { limitUsd, pool } = spendPool;
    const usd = request.usd ?? limitUsd;
    let pooled: Awaited<ReturnType<typeof pool.reserve>>;
    try {
      pooled = await pool.reserve({ runId, usd, limitUsd, now: now() });
    } catch (error) {
      await refundCredits(tenant, runId, now(), log);
      throw error;
    }
    if (pooled.refused) {
      await refundCredits(tenant, runId, now(), log);
      log.warn({ event: "spend_pool_exhausted", limitUsd }, "spend pool exhausted");
      throw new EntitlementRefusedError({ code: "spend_pool_exhausted" });
    }
    logSpendPoolCrossing(log, limitUsd, pooled.committedUsd - usd, pooled.committedUsd);
  }

  return {
    balances: reserved.created
      ? { before: reserved.balanceBefore, after: reserved.balanceAfter }
      : null,
    release: async () => {
      await refundCredits(tenant, runId, now(), log);
      if (spendPool === undefined) return;
      try {
        await spendPool.pool.close({ runId, usd: 0, now: now() });
      } catch (closeError) {
        log.error(
          { runId, err: { type: (closeError as Error).name } },
          "spend pool release failed after a run could not begin",
        );
      }
    },
  };
}

/** Same shape as the run ids the application service picks itself. */
function newRunId(): string {
  return `run-${Date.now()}-${randomUUID().slice(0, 8)}`;
}

/**
 * The sign-in mode gate on starting a run (ADR 0011, D13): the plan must allow the run's model
 * tiers and caps, and the organisation's credit balance must cover the run's estimate, which is
 * reserved for the run. Owner-token mode does not build this gate: the deployment's tenant has no
 * organisation row, which the plan assignment and the credit ledger both reference, so nothing
 * there is metered and nothing is refused, the same as the `internal` plan.
 */
export function createEntitlementGate(options: EntitlementGateOptions): EntitlementGate {
  const { service, entitlementsFor } = options;
  const now = options.now ?? (() => new Date());

  return {
    begin: async (request, log, begin) => {
      const tenant = entitlementsFor(request.tenantId);
      const entitlements = await tenant.entitlements();
      if (entitlements === undefined) throw new EntitlementRefusedError({ code: "plan_required" });

      const pricing = await priceRun(service, request);
      if (pricing.status === "tier_unknown") {
        throw new EntitlementRefusedError({ code: "model_tier_unknown", role: pricing.role });
      }
      for (const [role, tier] of [
        ["author", pricing.authorTier],
        ["critic", pricing.criticTier],
      ] as const) {
        if (!entitlements.modelTiers.includes(tier)) {
          throw new EntitlementRefusedError({ code: "model_tier_not_in_plan", role, tier });
        }
      }

      const { estimate } = pricing;
      const runId = newRunId();
      const hold = await holdCredits({
        tenant,
        reservationId: runId,
        credits: estimate.credits,
        estimateVersion: estimate.version,
        // The run's own cost limit, which the ceiling bounds; a run without one holds the whole pool.
        usd: request.workspace.maxCostUsd,
        caps: { maxConcurrent: entitlements.concurrentRuns, maxPerDay: entitlements.runsPerDay },
        now,
        log,
      });

      const result = await begin(runId).catch(async (error: unknown) => {
        // The run was never saved, so nothing may keep its credits, its concurrency slot or its
        // share of the spend pool.
        await hold.release();
        throw error;
      });
      // Once the run is saved, so a reservation refunded for a failed begin alerts on nothing. The
      // ledger read both balances under its lock, so racing starts cross a threshold once.
      if (hold.balances !== null) {
        logCreditCrossings(log, request.tenantId, hold.balances.before, hold.balances.after);
      }
      return result;
    },
  };
}
