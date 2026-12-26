import type { DraftContinuationOffer } from "@draft-loop/orchestrator";
import type { RunJob } from "@draft-loop/run-queue";
import {
  type CreditLedger,
  type PostgresTenancy,
  readSpendPoolLimitUsd,
  type SpendPool,
} from "@draft-loop/storage-postgres";

import { WorkerConfigError } from "./config-error.js";

/** What a run may use past its limit, once, to reach its first draft (#4139). */
export interface DraftContinuationConfig {
  readonly costUsd: number;
  readonly durationMs: number;
  /** The deployment's monthly spend pool, which the extra must fit when it is set. */
  readonly spendPoolLimitUsd?: number;
}

const defaultCostUsd = 2;
const maximumCostUsd = 10;
/** Enough for a plan's review, a draft and its critique at a high reasoning level. */
const continuationDurationMs = 30 * 60 * 1000;

/**
 * Reads `DRAFT_LOOP_DRAFT_CONTINUATION_USD`, the extra in US dollars; 2 when unset, and 0 turns
 * the continuation off.
 */
export function readDraftContinuation(env: NodeJS.ProcessEnv): DraftContinuationConfig | undefined {
  const text = (env.DRAFT_LOOP_DRAFT_CONTINUATION_USD ?? "").trim();
  const costUsd = text === "" ? defaultCostUsd : Number(text);
  if (!Number.isFinite(costUsd) || costUsd < 0 || costUsd > maximumCostUsd) {
    throw new WorkerConfigError(
      `DRAFT_LOOP_DRAFT_CONTINUATION_USD must be a number of US dollars from 0 to ${maximumCostUsd}.`,
    );
  }
  if (costUsd === 0) return undefined;
  const spendPoolLimitUsd = readSpendPoolLimitUsd(env);
  return {
    costUsd,
    durationMs: continuationDurationMs,
    ...(spendPoolLimitUsd === undefined ? {} : { spendPoolLimitUsd }),
  };
}

/** The credit and pool calls the offer makes in one organisation. */
interface ContinuationStorage {
  readonly creditLedger: Pick<CreditLedger, "reservationFor">;
  readonly spendPool: Pick<SpendPool, "extend">;
}

/**
 * Offers the extra to each run whose credits are reserved. A run without a reservation, as in
 * owner-token mode, spends its owner's money, so it never passes the limit they set.
 */
export function tenantDraftContinuation(options: {
  readonly tenancy: Pick<PostgresTenancy, "forTenant">;
  readonly config: DraftContinuationConfig;
}): (job: RunJob) => DraftContinuationOffer {
  const { costUsd, durationMs, spendPoolLimitUsd } = options.config;
  return (job) => ({
    costUsd,
    durationMs,
    claim: async () => {
      const storage: ContinuationStorage = options.tenancy.forTenant(job.tenantId);
      const reservation = await storage.creditLedger.reservationFor(job.runId);
      if (reservation?.state !== "open") return false;
      const extended = await storage.spendPool.extend({
        runId: job.runId,
        usd: costUsd,
        ...(spendPoolLimitUsd === undefined ? {} : { limitUsd: spendPoolLimitUsd }),
      });
      return !extended.refused;
    },
  });
}
