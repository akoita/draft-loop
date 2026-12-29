import {
  type ApiClient,
  ApiRequestError,
  type ApiSchemas,
} from "@draft-loop/client-core/api-client";
import { describe, expect, it } from "vitest";
import {
  balanceChip,
  balanceChipShort,
  balanceLine,
  creditCount,
  describeStartError,
  estimateLine,
  estimateNotes,
  planRefusalMessage,
  purchaseReturn,
  purchaseReturnText,
  readCredits,
  readEstimate,
  runsUsedUp,
  startPurchase,
} from "./credits-model.js";
import { syntheticCredits, syntheticEstimate } from "./test-fixtures.js";

function refusal(
  status: number,
  code: string,
  details: ConstructorParameters<typeof ApiRequestError>[4] = {},
) {
  return new ApiRequestError(status, code, "The API's own words.", undefined, details);
}

function clientAnswering(answer: () => unknown): ApiClient {
  return {
    call: async () => {
      const value = answer();
      if (value instanceof Error) throw value;
      return value as never;
    },
  };
}

describe("credit balance", () => {
  it("reads the remaining credits, the allowance and the period end", () => {
    expect(balanceLine(syntheticCredits, "en-GB")).toBe(
      "38 of 50 credits left. The period ends on 24 Nov 2026.",
    );
  });

  it("names granted credits and a single credit", () => {
    const line = balanceLine({
      ...syntheticCredits,
      allowance: 1,
      remaining: 1,
      grantsRemaining: 1,
    });
    expect(line).toContain("1 of 1 credit left.");
    expect(line).toContain("1 credit granted to you");
  });

  it("gives only the count when bought credits exceed the allowance", () => {
    const bought = { ...syntheticCredits, allowance: 8, remaining: 9, grantsRemaining: 1 };
    expect(balanceChip(bought)).toBe("9 credits left");
    expect(balanceLine(bought)).toContain("9 credits left.");
  });

  it("shortens the chip for a phone's header", () => {
    expect(balanceChipShort(syntheticCredits)).toBe("38 / 50");
    expect(balanceChipShort({ ...syntheticCredits, allowance: 8, remaining: 9 })).toBe("9");
    expect(
      balanceChipShort({ ...syntheticCredits, unlimited: true, allowance: null, remaining: null }),
    ).toBe("∞");
  });

  it("says plainly that an unlimited plan has no limit", () => {
    const unlimited = { ...syntheticCredits, unlimited: true, allowance: null, remaining: null };
    expect(balanceLine(unlimited)).toBe("Your plan has unlimited credits.");
  });

  it("is hidden when the route answers 404, as in owner-token mode", async () => {
    const state = await readCredits(clientAnswering(() => refusal(404, "not_found")));
    expect(state).toEqual({ kind: "hidden" });
  });

  it("reports a missing plan and other failures apart", async () => {
    expect(await readCredits(clientAnswering(() => refusal(403, "plan_required")))).toEqual({
      kind: "no-plan",
    });
    expect(await readCredits(clientAnswering(() => new Error("offline")))).toEqual({
      kind: "failed",
    });
    expect(await readCredits(clientAnswering(() => syntheticCredits))).toEqual({
      kind: "ready",
      credits: syntheticCredits,
    });
  });
});

describe("run estimate", () => {
  it("promises a fixed price and the refund", () => {
    expect(estimateLine(syntheticEstimate)).toContain(
      "This review costs 2 credits. The price won't",
    );
    expect(estimateLine({ ...syntheticEstimate, credits: 1 })).toBe(
      "This review costs 1 credit. The price won't go up, and you get the credit back if no draft comes out. Usually done within 35 minutes.",
    );
    expect(estimateNotes(syntheticEstimate)).toEqual([]);
  });

  it("gives a dollar range, never credits, where nothing is metered (#4144)", () => {
    const { plan: _plan, balance: _balance, ...owner } = syntheticEstimate;
    const forecast = { revisionLikely: true, lowUsd: 0.9, highUsd: 2.456 };
    expect(estimateLine({ ...owner, forecast })).toBe(
      "This review will probably cost US$0.90 to US$2.46 at your model providers. This is an estimate, not a price.",
    );
    expect(estimateLine(owner)).toBeNull();
  });

  it("warns when the limit probably leaves no room for a revision", () => {
    const forecast = { revisionLikely: false };
    expect(estimateNotes({ ...syntheticEstimate, forecast })).toEqual([
      expect.stringContaining("no room for a revision"),
    ]);
    // One round was asked for, so nothing is missing.
    expect(estimateNotes({ ...syntheticEstimate, maxRounds: 1, forecast })).toEqual([]);
  });

  it("says when the career profile is behind the documents, and nothing when it is current", () => {
    const careerProfile = {
      version: 3,
      used: true,
      newSourceCount: 0,
      changedSourceCount: 0,
      removedSourceCount: 0,
    };
    expect(estimateNotes({ ...syntheticEstimate, careerProfile })).toEqual([]);
    expect(
      estimateNotes({
        ...syntheticEstimate,
        careerProfile: { ...careerProfile, changedSourceCount: 1 },
      }),
    ).toEqual([expect.stringContaining("Your documents changed since you reviewed")]);
    expect(
      estimateNotes({ ...syntheticEstimate, careerProfile: { ...careerProfile, used: false } }),
    ).toEqual([expect.stringContaining("will not use it")]);
  });

  it("notes the recorded evaluation of a writer below the recall bar (#3388)", () => {
    const [note, ...rest] = estimateNotes({
      ...syntheticEstimate,
      writerRecall: {
        authorModelId: "writer-a",
        criticModelId: "critic-a",
        rounds: 1,
        date: "2026-10-30",
        recalled: 9,
        total: 34,
        recallPercent: 26,
        barPercent: 85,
        differs: ["rounds"],
        alternativeAuthorModelIds: [],
      },
    });
    expect(rest).toEqual([]);
    expect(note).toContain("stated 9 of 34 reference accomplishments (26%). The bar is 85%.");
    expect(note).toContain("This run uses a different number of rounds");
  });

  it("adds no note in owner-token mode, where the estimate has no plan or balance", () => {
    const { plan: _plan, balance: _balance, ...bare } = syntheticEstimate;
    expect(estimateNotes(bare)).toEqual([]);
  });

  it("adds no note for an unlimited plan", () => {
    const unlimited: ApiSchemas["RunEstimate"] = {
      ...syntheticEstimate,
      balance: { unlimited: true, remaining: null, sufficient: true },
    };
    expect(estimateNotes(unlimited)).toEqual([]);
  });

  it("notes a tier the plan does not allow", () => {
    expect(
      estimateNotes({
        ...syntheticEstimate,
        authorTier: "premium",
        plan: { allowed: false, code: "model_tier_not_in_plan", role: "author", tier: "premium" },
      }),
    ).toEqual([
      "Your plan does not include premium models for the author. Choose another preset or model.",
    ]);
  });

  it("says the day's runs are used and when they come back, in local time (#3126)", () => {
    const capped: ApiSchemas["RunEstimate"] = {
      ...syntheticEstimate,
      runsToday: { used: 2, limit: 2, resetsAt: "2026-11-20T00:00:00.000Z" },
    };
    const paris = { locale: "en-GB", timeZone: "Europe/Paris" };
    expect(runsUsedUp(capped, paris)).toBe(
      "Your plan allows 2 runs a day, and today's are used. Runs come back at 01:00.",
    );
    expect(estimateNotes(capped, paris)).toEqual([runsUsedUp(capped, paris)]);
    const left = { ...capped, runsToday: { ...capped.runsToday!, used: 1 } };
    expect(runsUsedUp(left, paris)).toBeUndefined();
    const unlimited = { ...capped, runsToday: { ...capped.runsToday!, limit: null } };
    expect(runsUsedUp(unlimited, paris)).toBeUndefined();
  });

  it("notes a missing plan", () => {
    expect(
      estimateNotes({ ...syntheticEstimate, plan: { allowed: false, code: "plan_required" } }),
    ).toEqual(["Your organisation has no plan yet."]);
  });

  it("notes a balance that is not enough, with what is left", () => {
    expect(
      estimateNotes({
        ...syntheticEstimate,
        credits: 4,
        balance: { unlimited: false, remaining: 1, sufficient: false },
      }),
    ).toEqual(["There are not enough credits left for this run. You have 1 credit."]);
  });

  it("reads the estimate for the application, or explains a refusal", async () => {
    const calls: unknown[] = [];
    const client: ApiClient = {
      call: async (operation, input) => {
        calls.push([operation, input]);
        return syntheticEstimate as never;
      },
    };
    expect(await readEstimate(client, "record-a", "app-1")).toEqual({
      kind: "ready",
      estimate: syntheticEstimate,
    });
    expect(calls).toEqual([
      [
        "GET /v1/workspaces/{workspaceId}/runs/estimate",
        { path: { workspaceId: "record-a" }, query: { applicationId: "app-1" } },
      ],
    ]);
    await readEstimate(client, "record-a", undefined, {
      author: { id: "writer", version: 6, effort: "high" },
      critic: { id: "critic", version: 1 },
    });
    expect(calls[1]).toEqual([
      "GET /v1/workspaces/{workspaceId}/runs/estimate",
      { path: { workspaceId: "record-a" }, query: { author: "writer@6:high", critic: "critic@1" } },
    ]);
    const unknown = await readEstimate(
      clientAnswering(() => refusal(422, "model_tier_unknown")),
      "record-a",
      undefined,
    );
    expect(unknown).toMatchObject({ kind: "failed" });
    expect(unknown.kind === "failed" && unknown.message).toContain("cannot price");
    const offline = await readEstimate(
      clientAnswering(() => new Error("offline")),
      "record-a",
      undefined,
    );
    expect(offline).toEqual({ kind: "failed", message: "The credit estimate could not be read." });
  });
});

describe("plan refusal messages", () => {
  it("explains insufficient credits with the estimate and what is left", () => {
    expect(
      planRefusalMessage(refusal(402, "credits_insufficient", { estimate: 4, remaining: 1 })),
    ).toBe(
      "This run needs 4 credits and you have 1 credit left. Ask the owner for more credits, or wait for the next period.",
    );
    expect(planRefusalMessage(refusal(402, "credits_insufficient"))).toContain(
      "needs more credits",
    );
  });

  it("names the role and tier the plan does not include", () => {
    const message = planRefusalMessage(
      refusal(403, "model_tier_not_in_plan", { role: "critic", tier: "premium" }),
    );
    expect(message).toContain("does not include premium models for the critic");
    expect(message).toContain("Ask the owner about a bigger plan.");
  });

  it("explains a missing plan and an unknown model tier", () => {
    expect(planRefusalMessage(refusal(403, "plan_required"))).toBe(
      "Your organisation has no plan yet. Ask the owner to choose one.",
    );
    expect(planRefusalMessage(refusal(422, "model_tier_unknown"))).toContain("cannot price");
  });

  it("says a spent deployment budget recovers next month", () => {
    expect(planRefusalMessage(refusal(503, "spend_pool_exhausted"))).toContain(
      "They open again on the 1st of next month.",
    );
  });

  it("explains each run cap", () => {
    expect(
      planRefusalMessage(refusal(429, "run_cap_reached", { cap: "concurrent", limit: 2 })),
    ).toBe(
      "Your plan allows 2 runs at the same time, and they are running. Wait for one to finish, then try again.",
    );
    expect(planRefusalMessage(refusal(429, "run_cap_reached", { cap: "per_day", limit: 1 }))).toBe(
      "Your plan allows 1 run a day, and today's is used. Try again later.",
    );
    expect(planRefusalMessage(refusal(429, "run_cap_reached", { cap: "per_day" }))).toBe(
      "Your plan's runs for today are used. Try again later.",
    );
  });

  it("explains a full plan for invites and for new records", () => {
    expect(
      planRefusalMessage(refusal(409, "plan_limit_reached", { limit: "seats", value: 3 })),
    ).toBe(
      "Your plan allows 3 seats, and all are taken. Remove a member, or ask the owner for a bigger plan, before inviting someone.",
    );
    expect(
      planRefusalMessage(
        refusal(409, "plan_limit_reached", { limit: "candidateRecords", value: 1 }),
      ),
    ).toBe(
      "Your plan allows 1 candidate, and it is in use. Delete a candidate you no longer need, or ask the owner for a bigger plan, before creating another.",
    );
    expect(planRefusalMessage(refusal(409, "plan_limit_reached"))).toContain("limit is reached");
  });

  it("leaves other errors to the generic text, and puts plan refusals first", () => {
    expect(planRefusalMessage(refusal(409, "run_active"))).toBeUndefined();
    expect(planRefusalMessage(new Error("offline"))).toBeUndefined();
    expect(describeStartError(refusal(409, "run_active"))).toBe("The API's own words.");
    expect(describeStartError(refusal(409, "storage_consent_required"))).toContain(
      "cannot be stored yet",
    );
    expect(describeStartError(refusal(402, "credits_insufficient"))).not.toBe(
      "The API's own words.",
    );
  });

  it("counts credits plainly", () => {
    expect(creditCount(0)).toBe("0 credits");
  });
});

describe("buying a credit pack", () => {
  const clientAnswering = (checkoutUrl: string) => {
    const calls: unknown[] = [];
    const client = {
      call: async (operation: string, input: unknown) => {
        calls.push([operation, input]);
        return { checkoutUrl };
      },
    } as unknown as ApiClient;
    return { client, calls };
  };

  it("asks for the pack's checkout and answers its address", async () => {
    const { client, calls } = clientAnswering("https://checkout.stripe.com/c/pay/cs_test_1");

    await expect(startPurchase(client, "pack-5")).resolves.toBe(
      "https://checkout.stripe.com/c/pay/cs_test_1",
    );
    expect(calls).toEqual([
      ["POST /v1/organisation/credit-purchases", { body: { pack: "pack-5" } }],
    ]);
  });

  it("refuses a payment page that is not HTTPS", async () => {
    const { client } = clientAnswering("http://checkout.stripe.com/c/pay/cs_test_1");
    await expect(startPurchase(client, "pack-1")).rejects.toThrow("not secure");
  });

  it("reads why the buyer is back from the address", () => {
    expect(purchaseReturn("?purchase=done")).toBe("done");
    expect(purchaseReturn("?x=1&purchase=cancelled")).toBe("cancelled");
    expect(purchaseReturn("?purchase=free")).toBeUndefined();
    expect(purchaseReturn("")).toBeUndefined();
    expect(purchaseReturnText("done")).toBe(
      "Payment received. New credits show in your balance within a minute.",
    );
    expect(purchaseReturnText("cancelled")).toBe("The payment was cancelled. Nothing was charged.");
  });
});
