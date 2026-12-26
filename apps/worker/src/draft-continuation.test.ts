import type { CreditReservation } from "@draft-loop/storage-postgres";
import { describe, expect, it, vi } from "vitest";

import { WorkerConfigError } from "./config-error.js";
import { readDraftContinuation, tenantDraftContinuation } from "./draft-continuation.js";

const job = { tenantId: "org-north", workspaceId: "workspace-1", runId: "run-1" };

describe("the draft continuation's setting (#4139)", () => {
  it("defaults to two dollars, takes another amount and turns off at zero", () => {
    expect(readDraftContinuation({})).toEqual({ costUsd: 2, durationMs: 1_800_000 });
    expect(
      readDraftContinuation({
        DRAFT_LOOP_DRAFT_CONTINUATION_USD: "1.5",
        DRAFT_LOOP_SPEND_POOL_USD: "40",
      }),
    ).toEqual({ costUsd: 1.5, durationMs: 1_800_000, spendPoolLimitUsd: 40 });
    expect(readDraftContinuation({ DRAFT_LOOP_DRAFT_CONTINUATION_USD: "0" })).toBeUndefined();
    for (const text of ["-1", "two", "11", "Infinity"]) {
      expect(() => readDraftContinuation({ DRAFT_LOOP_DRAFT_CONTINUATION_USD: text })).toThrow(
        WorkerConfigError,
      );
    }
  });
});

describe("who gets the extra (#4139)", () => {
  function offered(state: CreditReservation["state"] | undefined, refused = false) {
    const extend = vi.fn(async () => ({ refused }));
    const reservationFor = vi.fn(async () => (state === undefined ? undefined : { state }));
    const forTenant = vi.fn(() => ({ creditLedger: { reservationFor }, spendPool: { extend } }));
    const offer = tenantDraftContinuation({
      tenancy: { forTenant } as never,
      config: { costUsd: 2, durationMs: 60_000, spendPoolLimitUsd: 40 },
    })(job);
    return { offer, extend, forTenant };
  }

  it("is a run whose credits are reserved, while the month's pool has room", async () => {
    const { offer, extend, forTenant } = offered("open");
    expect(offer).toMatchObject({ costUsd: 2, durationMs: 60_000 });
    expect(await offer.claim?.()).toBe(true);
    expect(forTenant).toHaveBeenCalledWith("org-north");
    expect(extend).toHaveBeenCalledWith({ runId: "run-1", usd: 2, limitUsd: 40 });
    expect(await offered("open", true).offer.claim?.()).toBe(false);
  });

  it("is never a run without reserved credits, such as an owner-token run", async () => {
    for (const state of [undefined, "settled", "refunded"] as const) {
      const { offer, extend } = offered(state);
      expect(await offer.claim?.()).toBe(false);
      expect(extend).not.toHaveBeenCalled();
    }
  });
});
