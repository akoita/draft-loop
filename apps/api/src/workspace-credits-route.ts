import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { creditUsage } from "./credit-usage.js";
import type { TenantEntitlementsFor } from "./entitlement-gate.js";
import { apiError, apiErrorSchema } from "./errors.js";

const workspaceParams = z.strictObject({
  workspaceId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u, "must be a safe identifier"),
});

const workspaceCreditsSchema = z
  .object({
    unlimited: z.boolean().describe("An unlimited plan: nothing is refused for credits."),
    remaining: z
      .number()
      .int()
      .nullable()
      .describe("Credits a run may still reserve; null when unlimited."),
    allowance: z.number().int().nullable().describe("The period's credits; null when unlimited."),
    used: z.number().int().describe("Credits of the period's allowance already used or reserved."),
    reserved: z.number().int().describe("Credits held by runs still in flight."),
    periodEnd: z.string().nullable().describe("The UTC date the period ends, exclusive."),
    warning: z
      .boolean()
      .describe(
        "True once what a run can still draw on, grants included, is at most the last 20% of the allowance.",
      ),
  })
  .meta({ id: "WorkspaceCredits" });

export interface WorkspaceCreditsRouteOptions {
  readonly entitlementsFor: TenantEntitlementsFor;
  readonly now?: () => Date;
}

/**
 * The organisation's credit balance, addressed by workspace so an agent grant, which reaches only
 * its person's workspace, can read it (#3407). It holds the balance only: no plan, no prices and
 * no credit packs, since buying credits stays with the person in Redakloop. Sign-in mode only.
 */
export function registerWorkspaceCreditsRoute(
  parent: FastifyInstance,
  options: WorkspaceCreditsRouteOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  const now = options.now ?? (() => new Date());

  app.get(
    "/v1/workspaces/:workspaceId/credits",
    {
      schema: {
        summary: "Read the credit balance of the workspace's organisation",
        description:
          "The balance a run reserves from, for the member or an agent with applications:read. An organisation with no plan answers 403 plan_required.",
        params: workspaceParams,
        response: { 200: workspaceCreditsSchema, 403: apiErrorSchema, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const { caller } = request;
      if (caller?.kind !== "member") {
        return reply.code(404).send(apiError("not_found", "No such route."));
      }
      const tenant = options.entitlementsFor(caller.tenantId);
      if ((await tenant.assignment()) === undefined) {
        return reply
          .code(403)
          .send(
            apiError(
              "plan_required",
              "The organisation has no plan yet; the operator assigns one.",
            ),
          );
      }
      const balance = await tenant.ledger.balance(now());
      const { used, warning } = creditUsage(balance);
      return {
        unlimited: balance.unlimited,
        remaining: balance.unlimited ? null : balance.remaining,
        allowance: balance.unlimited ? null : balance.allowance,
        used,
        reserved: balance.reserved,
        periodEnd: balance.periodEnd,
        warning,
      };
    },
  );
}
