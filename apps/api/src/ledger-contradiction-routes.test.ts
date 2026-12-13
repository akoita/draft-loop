import { CallCostBudgetError } from "@draft-loop/orchestrator";
import { createMemoryAccomplishmentLedgerStore } from "@draft-loop/storage/accomplishment-ledgers";
import { fixtureAccomplishmentLedger } from "@draft-loop/storage/accomplishment-ledgers-conformance";
import Fastify, { type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type LedgerContradictionRoutesOptions,
  registerLedgerContradictionRoutes,
} from "./ledger-contradiction-routes.js";

const url = "/v1/workspaces/owner/profiles/profile-1/ledger/contradictions";
const storeId = "workspace-0001";

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const allowed = {
  current: async () => ({
    "provider-transmission": { action: "granted", providers: ["anthropic"] },
  }),
};

async function api(
  overrides: {
    readonly execute?: (request: unknown) => Promise<unknown>;
    readonly consents?: unknown;
    readonly route?: boolean;
    readonly ledger?: boolean;
  } = {},
) {
  const store = createMemoryAccomplishmentLedgerStore();
  const base = fixtureAccomplishmentLedger(1, 3);
  const [only] = base.entries;
  if (only === undefined) throw new Error("fixture needs an entry");
  // Two entries: a ledger with one makes no call.
  const ledger = { ...base, entries: [only, { ...only, id: `${only.id}-again` }] };
  if (overrides.ledger !== false) await store.insert(storeId, ledger);
  const execute = vi.fn(
    overrides.execute ??
      (async () => ({
        output: { contradictions: [] },
        modelId: "claude-haiku-5-5",
        usage: { inputTokens: 100, outputTokens: 10 },
        cost: { estimatedUsd: 0.002 },
      })),
  );
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerLedgerContradictionRoutes(app, {
    service: { readWorkspace: async () => ({ id: storeId }) },
    workspaceRoot: (workspaceId: string) => workspaceId,
    ledgers: { store },
    material: {
      route: overrides.route === false ? undefined : () => ({ execute }),
      allowProviderData: true,
    },
    ...(overrides.consents === null ? {} : { consents: overrides.consents ?? allowed }),
  } as unknown as LedgerContradictionRoutesOptions);
  const response = await app.inject({ method: "POST", url });
  return { status: response.statusCode, body: response.json(), execute, ledger };
}

describe("ledger contradiction check route", () => {
  it("returns the groups the model names over entries of the ledger, with the cost", async () => {
    const { ledger } = await api();
    await app?.close();
    const [first, second] = ledger.entries;
    if (first === undefined || second === undefined) throw new Error("fixture needs two entries");
    const result = await api({
      execute: async () => ({
        output: {
          contradictions: [
            { entry_ids: [first.id, second.id], kinds: ["part"], question: "Built or extended?" },
            { entry_ids: [first.id, "unknown"], kinds: ["date"], question: "Dropped" },
          ],
        },
        modelId: "claude-haiku-5-5",
        usage: { inputTokens: 900, outputTokens: 40 },
        cost: { estimatedUsd: 0.01 },
      }),
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      ledgerVersion: 1,
      contradictions: [
        { entryIds: [first.id, second.id], kinds: ["part"], question: "Built or extended?" },
      ],
      model: { provider: "anthropic", model: "claude-haiku-5-5" },
      promptVersion: "ledger-contradictions-v1",
      costUsd: 0.01,
    });
    expect(result.execute).toHaveBeenCalledTimes(1);
  });

  it("answers 404 without a ledger, 503 without a model and 409 without consent", async () => {
    expect((await api({ ledger: false })).status).toBe(404);
    await app?.close();
    const noModel = await api({ route: false });
    expect([noModel.status, noModel.body.error.code]).toEqual([503, "model_unavailable"]);
    await app?.close();
    const noConsent = await api({ consents: null });
    expect([noConsent.status, noConsent.body.error.code]).toEqual([409, "consent_required"]);
    expect(noConsent.execute).not.toHaveBeenCalled();
  });

  it("answers 409 when the check could pass its cost cap", async () => {
    const capped = await api({
      execute: async () => {
        throw new CallCostBudgetError(1, 0.5);
      },
    });
    expect([capped.status, capped.body.error.code]).toEqual([409, "cost_cap_reached"]);
  });
});
