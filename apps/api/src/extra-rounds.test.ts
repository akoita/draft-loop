import type { RunSnapshot } from "@draft-loop/orchestrator";
import type { ReviewScreenState } from "@draft-loop/ui/model";
import type { FastifyBaseLogger } from "fastify";
import { describe, expect, it, vi } from "vitest";

import type { TenantEntitlements } from "./entitlement-gate.js";
import { withExtraRounds } from "./extra-round-view.js";
import { createExtraRounds } from "./extra-rounds.js";

const at = "2026-10-24T09:00:00.000Z";
const member = { kind: "member", tenantId: "org-north", memberId: "m1", role: "owner" } as never;
const log = { warn: vi.fn(), error: vi.fn(), info: vi.fn() } as unknown as FastifyBaseLogger;

/** A checked review of invented numbers, with every round its workspace allows used. */
function checkedRun(maxRounds = 2): RunSnapshot {
  return {
    runId: "run-1",
    state: "awaiting-approval",
    round: maxRounds,
    artifact: { id: "artifact-1", version: 2 },
    budget: { maxRounds, maxCostUsd: 4 },
    totalCostUsd: 1,
    startedAt: at,
    updatedAt: at,
    executionHistory: [
      {
        runId: "run-1",
        step: "critic",
        status: "completed",
        round: maxRounds,
        estimatedUsd: 1,
      },
    ],
  } as unknown as RunSnapshot;
}

const balance = { allowance: 10, remaining: 5, unlimited: false } as never;

function rounds(options: { paid?: object | undefined; refused?: object } = {}) {
  const ledger = {
    reservationFor: vi.fn(async () =>
      "paid" in options ? options.paid : { state: "settled", credits: 1, estimateVersion: 3 },
    ),
    reserve: vi.fn(
      async () =>
        options.refused ?? {
          refused: null,
          created: true,
          balanceBefore: balance,
          balanceAfter: balance,
        },
    ),
    refund: vi.fn(async () => ({ changed: true, reservation: undefined })),
  };
  const pool = {
    reserve: vi.fn(async () => ({ refused: false, committedUsd: 1 })),
    close: vi.fn(async () => true),
  };
  const tenant = {
    entitlements: async () => ({ concurrentRuns: 2, runsPerDay: 1 }),
    ledger,
    spendPool: { limitUsd: 40, pool },
  } as unknown as TenantEntitlements;
  return {
    ledger,
    pool,
    extraRounds: createExtraRounds({ entitlementsFor: () => tenant, now: () => new Date(at) }),
  };
}

describe("one more round past a review's limits (#3649)", () => {
  it("costs what a two-round review on the same models costs", async () => {
    expect(await rounds().extraRounds.offer(member, checkedRun())).toEqual({ credits: 1 });
    const four = rounds({ paid: { state: "settled", credits: 4, estimateVersion: 3 } });
    expect(await four.extraRounds.offer(member, checkedRun(4))).toEqual({ credits: 2 });
  });

  it("is offered only on a paid review of a member with no revision left", async () => {
    const { extraRounds } = rounds();
    expect(await extraRounds.offer({ kind: "owner-token" } as never, checkedRun())).toBeNull();
    expect(await extraRounds.offer(member, { ...checkedRun(), round: 1 })).toBeNull();
    for (const paid of [undefined, { state: "refunded", credits: 1 }]) {
      expect(await rounds({ paid }).extraRounds.offer(member, checkedRun())).toBeNull();
    }
  });

  it("holds the credits before the run changes, outside the day's run limit", async () => {
    const { extraRounds, ledger, pool } = rounds();
    const change = vi.fn(async (_reservationId: string) => checkedRun());

    await extraRounds.buy(member, checkedRun(), log, change);

    const [reservationId] = change.mock.calls[0] ?? [];
    expect(reservationId).toMatch(/^run-1#round-/u);
    expect(ledger.reserve).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ runId: reservationId, credits: 1, caps: { maxConcurrent: 2 } }),
    );
    expect(pool.reserve).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ runId: reservationId, usd: 3 }),
    );
    expect(ledger.refund).not.toHaveBeenCalled();
  });

  it("returns the credits when the run could not change, and changes nothing when refused", async () => {
    const failing = rounds();
    await expect(
      failing.extraRounds.buy(member, checkedRun(), log, async () => {
        throw new Error("conflict");
      }),
    ).rejects.toThrow("conflict");
    expect(failing.ledger.refund).toHaveBeenCalledOnce();
    expect(failing.pool.close).toHaveBeenCalledOnce();

    const change = vi.fn();
    const poor = rounds({ refused: { refused: "insufficient", balance: { remaining: 0 } } });
    await expect(poor.extraRounds.buy(member, checkedRun(), log, change)).rejects.toMatchObject({
      refusal: { code: "credits_insufficient", estimate: 1, remaining: 0 },
    });
    await expect(
      rounds({ paid: undefined }).extraRounds.buy(member, checkedRun(), log, change),
    ).rejects.toThrow(/not on offer/u);
    expect(change).not.toHaveBeenCalled();
  });

  it("shows a round bought or on offer as one the review has room for", () => {
    const state = {
      round: 2,
      revisionBlocked: "rounds",
      providerTransmissionPreflight: { budget: { maxRounds: 2 } },
    } as unknown as ReviewScreenState;

    expect(withExtraRounds(state, {}, null)).toBe(state);
    expect(withExtraRounds(state, {}, { credits: 1 })).toMatchObject({
      revisionBlocked: null,
      extraRound: { credits: 1 },
      providerTransmissionPreflight: { budget: { maxRounds: 3 } },
    });
    const bought = { ...state, round: 3 };
    expect(withExtraRounds(bought, { extraRounds: [{}] as never }, null)).toMatchObject({
      revisionBlocked: "rounds",
      providerTransmissionPreflight: { budget: { maxRounds: 3 } },
    });
  });
});
