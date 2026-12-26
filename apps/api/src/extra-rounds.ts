import { randomUUID } from "node:crypto";
import {
  budgetBeforeExtras,
  extraRoundOffer,
  extraRoundReservationId,
  type RunSnapshot,
  RunTransitionError,
} from "@draft-loop/orchestrator";
import type { FastifyBaseLogger, FastifyRequest } from "fastify";

import { logCreditCrossings } from "./credit-usage.js";
import {
  type CreditHold,
  EntitlementRefusedError,
  holdCredits,
  type TenantEntitlementsFor,
} from "./entitlement-gate.js";

/** One more round a member can buy for a review whose limits leave no room for it (#3649). */
export interface OfferedExtraRound {
  readonly credits: number;
}

export interface ExtraRounds {
  /** What one more round costs the caller, or null when it is not on offer. */
  readonly offer: (
    caller: FastifyRequest["caller"],
    run: RunSnapshot,
  ) => Promise<OfferedExtraRound | null>;
  /**
   * Holds the round's credits, then runs `change` with the reservation that pays for it. A
   * refusal throws before `change` runs; if `change` throws, the credits are returned.
   */
  readonly buy: (
    caller: FastifyRequest["caller"],
    run: RunSnapshot | undefined,
    log: FastifyBaseLogger,
    change: (reservationId: string) => Promise<RunSnapshot>,
  ) => Promise<RunSnapshot>;
}

export interface ExtraRoundsOptions {
  readonly entitlementsFor: TenantEntitlementsFor;
  readonly now?: () => Date;
}

/** A first draft and one revision are what the smallest review pays for. */
const roundsPerPrice = 2;
/** The pool refuses an empty reservation; a run on free models still holds a cent. */
const smallestHoldUsd = 0.01;

/**
 * Sells one more round of a checked review (#3649). The price follows what the review itself
 * cost: the credits of a two-round review on the same models. Only a review whose own credits
 * were spent can buy one, so a review paid outside the ledger, or refunded, is never offered it.
 */
export function createExtraRounds(options: ExtraRoundsOptions): ExtraRounds {
  const now = options.now ?? (() => new Date());

  const priced = async (caller: FastifyRequest["caller"], run: RunSnapshot | undefined) => {
    if (caller?.kind !== "member" || run === undefined) return null;
    const offer = extraRoundOffer(run, now().toISOString());
    if (offer === null) return null;
    const tenant = options.entitlementsFor(caller.tenantId);
    const paid = await tenant.ledger.reservationFor?.(run.runId);
    if (paid?.state !== "settled") return null;
    const shares = Math.max(1, Math.ceil(budgetBeforeExtras(run).maxRounds / roundsPerPrice));
    return {
      tenantId: caller.tenantId,
      tenant,
      offer,
      credits: Math.ceil(paid.credits / shares),
      estimateVersion: paid.estimateVersion,
    };
  };

  return {
    offer: async (caller, run) => {
      const price = await priced(caller, run);
      return price === null ? null : { credits: price.credits };
    },
    buy: async (caller, run, log, change) => {
      const price = await priced(caller, run);
      if (price === null || run === undefined) {
        throw new RunTransitionError("One more round is not on offer for this run.");
      }
      const { tenant } = price;
      const entitlements = await tenant.entitlements();
      if (entitlements === undefined) throw new EntitlementRefusedError({ code: "plan_required" });
      const reservationId = extraRoundReservationId(run.runId, randomUUID().slice(0, 8));
      const hold: CreditHold = await holdCredits({
        tenant,
        reservationId,
        credits: price.credits,
        estimateVersion: price.estimateVersion,
        usd: Math.max(smallestHoldUsd, price.offer.spendUsd),
        // The round belongs to a review already started, so it takes no slot of the day.
        caps: { maxConcurrent: entitlements.concurrentRuns },
        now,
        log,
      });
      const changed = await change(reservationId).catch(async (error: unknown) => {
        await hold.release();
        throw error;
      });
      if (hold.balances !== null) {
        logCreditCrossings(log, price.tenantId, hold.balances.before, hold.balances.after);
      }
      return changed;
    },
  };
}
