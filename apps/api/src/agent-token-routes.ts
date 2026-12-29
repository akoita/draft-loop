import type { ApplicationService } from "@draft-loop/application";
import {
  type AgentTokenRecord,
  type AgentTokenStore,
  agentSpendMonth,
  agentSpentCents,
  agentTokenScopes,
  defaultAgentTokenLifetimeDays,
  defaultAgentTokenScopes,
  isAgentTokenActive,
  maximumActiveAgentTokens,
  maximumAgentMonthlyCapCents,
  maximumAgentTokenLifetimeDays,
} from "@draft-loop/storage/agent-tokens";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { agentTokenHash, newAgentToken } from "./agent-token-auth.js";
import { apiError, apiErrorSchema } from "./errors.js";

export interface AgentTokenRoutesOptions {
  readonly service: ApplicationService;
  readonly workspaceRoot: (workspaceId: string) => string;
  /** The request's tenant's tokens. */
  readonly tokensFor: (request: FastifyRequest) => AgentTokenStore;
  /**
   * In sign-in mode, the member a new token acts as and the tenant its secret names (#2784);
   * undefined for the self-hosted owner, whose tokens name neither.
   */
  readonly issuerOf?: (
    request: FastifyRequest,
  ) => { readonly tenantId: string; readonly memberId: string } | undefined;
  readonly now?: () => Date;
}

const workspaceParams = z.strictObject({
  workspaceId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u, "must be a safe identifier"),
});

const tokenParams = workspaceParams.extend({
  tokenId: z.string().regex(/^dlat_[A-Za-z0-9_-]{8,64}$/u, "must be an agent token id"),
});

const scopeSchema = z
  .enum(agentTokenScopes)
  .describe(
    "journal: record work and list note titles. applications:read: list and read job applications and run state. jobs:write: add a job application from pasted job text. drafts:read: read a run's exports and the saved cover letters and interview questions. runs:start: price and start CV runs on a reviewed brief, and draft cover letters and interview questions, within the token's monthly spend cap. evidence:write: file project cards about code repositories, which wait for the candidate's approval. profile:suggest: read the reviewed career profile and suggest updates, which wait for the candidate's decision. review:read: read a run's review, the draft waiting for approval and its findings. review:decide: record the candidate's decisions on findings, with a reason for a rejection or a known gap, and edit blocks of the draft; approval stays with the candidate. cv:write: read the career passages a CV is written from and check that CV, only where the server turns it on.",
  );

const tokenSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    scopes: z.array(scopeSchema).describe("What the token may do."),
    created_at: z.string(),
    expires_at: z.string().describe("When the token stops working."),
    revoked_at: z.string().optional(),
    active: z.boolean().describe("False once the token is revoked or expired."),
    monthly_cap_usd: z
      .number()
      .optional()
      .describe("With runs:start: what the token may reserve each UTC month."),
    spent_this_month_usd: z
      .number()
      .optional()
      .describe("With runs:start: what it reserved this UTC month."),
  })
  .meta({ id: "AgentToken" });

const issuedSchema = tokenSchema
  .extend({
    token: z
      .string()
      .describe("The secret, shown only in this answer; the server keeps only its hash."),
  })
  .meta({ id: "IssuedAgentToken" });

const issueBody = z.strictObject({
  label: z.string().trim().min(1).max(120).describe("Who holds it, such as the agent's name."),
  expires_in_days: z
    .number()
    .int()
    .min(1)
    .max(maximumAgentTokenLifetimeDays)
    .optional()
    .describe(`Days until the token stops working; ${defaultAgentTokenLifetimeDays} by default.`),
  scopes: z
    .array(scopeSchema)
    .min(1)
    .max(agentTokenScopes.length)
    .optional()
    .describe('What the token may do; ["journal"] by default.'),
  monthly_cap_usd: z
    .number()
    .min(0.01)
    .max(maximumAgentMonthlyCapCents / 100)
    .multipleOf(0.01)
    .optional()
    .describe(
      "Required with runs:start, refused without it: the US dollars the token may reserve each UTC month. Each run reserves the workspace's per-run cost limit, and each draft its cost cap.",
    ),
});

const errors = { 400: apiErrorSchema, 404: apiErrorSchema, 409: apiErrorSchema } as const;

const dayMs = 86_400_000;

function view(token: AgentTokenRecord, at: Date) {
  const cap = token.monthlyCapCents;
  return {
    ...(cap === undefined
      ? {}
      : {
          monthly_cap_usd: cap / 100,
          spent_this_month_usd: agentSpentCents(token, agentSpendMonth(at)) / 100,
        }),
    id: token.id,
    label: token.label,
    scopes: [...token.scopes],
    created_at: token.createdAt,
    expires_at: token.expiresAt,
    ...(token.revokedAt === undefined ? {} : { revoked_at: token.revokedAt }),
    active: isAgentTokenActive(token, at),
  };
}

/**
 * Agent tokens (#2159): issued for one workspace with scopes (#2438), listed without their secrets
 * and revoked one at a time, by the self-hosted owner or, on the hosted service, a signed-in
 * member, whose token acts as them (#2784). An agent token itself never reaches these routes.
 */
export function registerAgentTokenRoutes(
  parent: FastifyInstance,
  options: AgentTokenRoutesOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  const { service, workspaceRoot, tokensFor } = options;
  const now = options.now ?? (() => new Date());
  const requireWorkspace = async (workspaceId: string) => {
    await service.readWorkspace(workspaceRoot(workspaceId));
  };
  const path = "/v1/workspaces/:workspaceId/agent-tokens";

  app.post(
    path,
    {
      schema: {
        summary: "Issue an agent token",
        description: `A token for an agent that reaches only the routes its scopes admit in this workspace: journal (record_work, list_work), applications:read (applications and run state), jobs:write (a job application from pasted text) drafts:read (a run's exports and the saved cover letters and interview questions), runs:start (price and start CV runs, and draft cover letters and interview questions, within monthly_cap_usd, which it requires) evidence:write (add_project: project cards that wait for the candidate's approval) profile:suggest (get_profile, suggest_profile_update, list_profile_suggestions, get_accomplishment_ledger: reads, and changes that wait for the candidate's decision) review:read (get_review: a run's draft under review and its findings; get_findings_report: every round's findings and coverage; read only) and review:decide (decide_findings, edit_draft_block: decisions the candidate asked for, recorded as the agent's; never the approval). Approvals, consent and settings stay with the person. It expires after expires_in_days (${defaultAgentTokenLifetimeDays} by default, at most ${maximumAgentTokenLifetimeDays}). A workspace holds at most ${maximumActiveAgentTokens} active tokens (409 agent_token_limit); revoke one first. The secret is in this answer only.`,
        params: workspaceParams,
        body: issueBody,
        response: { 201: issuedSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { workspaceId } = request.params;
      await requireWorkspace(workspaceId);
      const tokens = tokensFor(request);
      const issuer = options.issuerOf?.(request);
      const at = now();
      const active = (await tokens.list(workspaceId)).filter((token) =>
        isAgentTokenActive(token, at),
      );
      if (active.length >= maximumActiveAgentTokens) {
        return reply
          .code(409)
          .send(
            apiError(
              "agent_token_limit",
              `This workspace already has ${maximumActiveAgentTokens} active agent tokens; revoke one first.`,
            ),
          );
      }
      const scopes = agentTokenScopes.filter((scope) =>
        (request.body.scopes ?? defaultAgentTokenScopes).includes(scope),
      );
      const cap = request.body.monthly_cap_usd;
      if (scopes.includes("runs:start") !== (cap !== undefined)) {
        return reply
          .code(400)
          .send(
            apiError(
              "agent_spend_cap_mismatch",
              "A token that starts runs needs monthly_cap_usd, and only such a token takes one.",
            ),
          );
      }
      const issued = newAgentToken(issuer?.tenantId);
      const lifetimeDays = request.body.expires_in_days ?? defaultAgentTokenLifetimeDays;
      const record: AgentTokenRecord = {
        id: issued.id,
        workspaceId,
        label: request.body.label,
        createdAt: at.toISOString(),
        expiresAt: new Date(at.getTime() + lifetimeDays * dayMs).toISOString(),
        scopes,
        ...(cap === undefined ? {} : { monthlyCapCents: Math.round(cap * 100) }),
        ...(issuer === undefined ? {} : { memberId: issuer.memberId }),
      };
      await tokens.insert({ ...record, secretHash: agentTokenHash(issued.token) });
      request.log.info(
        {
          agentTokenId: record.id,
          expiresAt: record.expiresAt,
          scopes: record.scopes,
          monthlyCapCents: record.monthlyCapCents,
        },
        "agent token issued",
      );
      return reply.code(201).send({ ...view(record, at), token: issued.token });
    },
  );

  app.get(
    path,
    {
      schema: {
        summary: "List agent tokens",
        description:
          "The workspace's agent tokens, newest first, without their secrets; `active` is false once one is revoked or expired.",
        params: workspaceParams,
        response: { 200: z.object({ tokens: z.array(tokenSchema) }), ...errors },
      },
    },
    async (request) => {
      const { workspaceId } = request.params;
      await requireWorkspace(workspaceId);
      const at = now();
      return {
        tokens: (await tokensFor(request).list(workspaceId)).map((token) => view(token, at)),
      };
    },
  );

  app.delete(
    `${path}/:tokenId`,
    {
      schema: {
        summary: "Revoke an agent token",
        description: "The token is refused from now on; the other tokens keep working.",
        params: tokenParams,
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      const { workspaceId, tokenId } = request.params;
      await requireWorkspace(workspaceId);
      if (!(await tokensFor(request).revoke(workspaceId, tokenId, now().toISOString()))) {
        return reply
          .code(404)
          .send(apiError("agent_token_not_found", "No such active agent token."));
      }
      request.log.info({ agentTokenId: tokenId }, "agent token revoked");
      return reply.code(204).send(null);
    },
  );
}
