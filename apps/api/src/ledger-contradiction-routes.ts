import { catalogModelPricing } from "@draft-loop/application";
import { failedCallCostUsd, guardCallCost } from "@draft-loop/application/call-cost-guard";
import {
  findLedgerContradictions,
  ledgerContradictionKinds,
  ledgerContradictionModel,
  ledgerContradictionPromptVersion,
  maximumAskedLedgerContradictions,
} from "@draft-loop/application/ledger-contradictions";
import { CallCostBudgetError } from "@draft-loop/orchestrator";
import type { ConsentLedger } from "@draft-loop/storage/consent-ledger";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  type ApplicationMaterialParts,
  errors,
  permitsAnthropic,
  providerFailureOf,
} from "./application-material-routes.js";
import { consentRecordId } from "./consent-routes.js";
import { apiError } from "./errors.js";
import type { LedgerRoutesOptions } from "./ledger-routes.js";

/**
 * Check my list for contradictions (#3841): one call to the cheap writer model over the newest
 * ledger's entries, one compact line each, answered with the groups that describe the same work
 * and disagree. Nothing is stored: the route returns the groups and logs ids, token counts and the
 * cost, never an entry's words. The candidate answers through the ledger's corrections.
 */

export const ledgerContradictionsPath =
  "/v1/workspaces/:workspaceId/profiles/:profileId/ledger/contradictions";

/** The most one check spends. A list priced above it is refused before the call. */
export const ledgerContradictionsMaxCostUsd = 0.5;

export interface LedgerContradictionRoutesOptions
  extends Pick<LedgerRoutesOptions, "service" | "workspaceRoot"> {
  readonly ledgers: Pick<LedgerRoutesOptions["ledgers"], "store">;
  readonly material: Pick<ApplicationMaterialParts, "route" | "allowProviderData">;
  readonly consents?: ConsentLedger;
}

const params = z.strictObject({ workspaceId: z.string().min(1), profileId: z.string().min(1) });

const bodySchema = z
  .strictObject({
    asked: z
      .array(z.array(z.string().min(1).max(200)).min(2).max(12))
      .max(maximumAskedLedgerContradictions)
      .optional()
      .describe(
        "Groups of entry ids the candidate was already asked about: the check returns only groups not asked yet.",
      ),
    focus: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        "An entry id: the check looks only for entries that tell the same work as this one and returns only groups that hold it.",
      ),
  })
  .nullish();

const responseSchema = z.strictObject({
  ledgerVersion: z.number().int().describe("The ledger version that was checked."),
  checkedEntries: z.number().int().describe("Entries read: all but those marked wrong."),
  contradictions: z.array(
    z.strictObject({
      entryIds: z.array(z.string()).min(2),
      kinds: z.array(z.enum(ledgerContradictionKinds)).min(1),
      question: z.string(),
    }),
  ),
  model: z.strictObject({ provider: z.string(), model: z.string() }).nullable(),
  promptVersion: z.string().nullable(),
  costUsd: z.number(),
});

export function registerLedgerContradictionRoutes(
  parent: FastifyInstance,
  options: LedgerContradictionRoutesOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  const { service, workspaceRoot, ledgers, material, consents } = options;

  app.post(
    ledgerContradictionsPath,
    {
      schema: {
        summary: "Check a career profile's accomplishment ledger for contradictions",
        description: `Makes one model call over the newest ledger, one compact line per entry not marked wrong, and returns the groups of entries that describe the same work and disagree on the candidate's part, a figure, a date or the extent of the work, each with one question for the candidate, at most 20 groups a call. A body with "asked" lists the groups already asked, so the call returns only new ones; with "focus", an entry id, it returns only groups that hold that entry. Nothing is stored and nothing is changed: answers go through the ledger's corrections. Counted in the plan's model calls per day. 404 when the profile has no ledger; 409 consent_required without the consent to send material to Anthropic; 409 cost_cap_reached when the check could pass US$${ledgerContradictionsMaxCostUsd}; 503 when no model is configured or model calls are paused. Only people may call it.`,
        params,
        body: bodySchema,
        response: { 200: responseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { workspaceId, profileId } = request.params;
      const storeId = (await service.readWorkspace(workspaceRoot(workspaceId))).id;
      const ledger = await ledgers.store.newestForProfile(storeId, profileId);
      if (ledger === undefined) {
        return reply.code(404).send(apiError("not_found", "No ledger of this profile."));
      }
      const focus = request.body?.focus;
      if (
        focus !== undefined &&
        !ledger.entries.some((entry) => entry.id === focus && entry.review?.wrong !== true)
      ) {
        return reply
          .code(404)
          .send(apiError("not_found", "No such accomplishment to check in this ledger."));
      }
      if (material.route === undefined || !material.allowProviderData) {
        return reply
          .code(503)
          .send(apiError("model_unavailable", "No model is configured for this check."));
      }
      const recordId = await consentRecordId(service, workspaceRoot, workspaceId);
      if (consents === undefined || !permitsAnthropic(await consents.current(recordId))) {
        return reply
          .code(409)
          .send(
            apiError(
              "consent_required",
              "This check sends your accomplishments to Anthropic. Allow it first.",
            ),
          );
      }

      const model = ledgerContradictionModel();
      const price = catalogModelPricing(model);
      const routed = material.route({
        configuredModel: model,
        ...(price === undefined ? {} : { pricing: price }),
      });
      let spentUsd = 0;
      // Logs the model, tokens and cost of the call, never an entry.
      const recording = {
        execute: async (modelRequest: Parameters<typeof routed.execute>[0]) => {
          const response = await routed.execute(modelRequest).catch((error: unknown) => {
            spentUsd += failedCallCostUsd(error);
            throw error;
          });
          const cost = response.cost.estimatedUsd ?? 0;
          spentUsd += cost;
          request.log.info(
            {
              workspaceId,
              profileId,
              model: response.modelId,
              inputTokens: response.usage.inputTokens,
              outputTokens: response.usage.outputTokens,
              costUsd: cost,
            },
            "ledger contradiction check model call",
          );
          return response;
        },
      };
      try {
        const found = await findLedgerContradictions(
          {
            executor: guardCallCost(recording, ledgerContradictionsMaxCostUsd) as never,
            model,
            dataPolicy: {
              allowTransmission: true,
              allowedCompanies: ["anthropic"],
              sensitiveData: true,
              sensitiveDataAcknowledged: true,
            },
            contextId: profileId,
          },
          ledger.entries,
          request.body?.asked ?? [],
          focus,
        );
        request.log.info(
          {
            workspaceId,
            profileId,
            ledgerVersion: ledger.version,
            checkedEntries: found.checkedEntries,
            contradictions: found.contradictions.length,
            spentUsd,
          },
          "ledger contradictions checked",
        );
        const called = found.checkedEntries >= 2;
        return reply.send({
          ledgerVersion: ledger.version,
          checkedEntries: found.checkedEntries,
          contradictions: found.contradictions.map((group) => ({
            entryIds: [...group.entryIds],
            kinds: [...group.kinds],
            question: group.question,
          })),
          model: called ? { provider: model.company, model: model.modelId } : null,
          promptVersion: called ? ledgerContradictionPromptVersion : null,
          costUsd: spentUsd,
        });
      } catch (error) {
        if (error instanceof CallCostBudgetError) {
          request.log.info(
            { workspaceId, profileId, spentUsd },
            "ledger contradiction check capped",
          );
          return reply
            .code(409)
            .send(
              apiError(
                "cost_cap_reached",
                "Checking this list could pass the server's cost cap for one check.",
              ),
            );
        }
        const failure = providerFailureOf(error);
        if (failure !== undefined) {
          request.log.warn(
            { workspaceId, profileId, ...failure, spentUsd },
            "ledger contradiction check model failed",
          );
          return reply
            .code(502)
            .send(
              apiError(
                "contradiction_check_failed",
                "The check's answer could not be used. Nothing was changed; try again.",
              ),
            );
        }
        throw error;
      }
    },
  );
}
