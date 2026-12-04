import type { MemberSettingsStore } from "@draft-loop/storage/member-settings";
import { TenantDirectoryError } from "@draft-loop/storage/tenant-directory";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { apiError, apiErrorSchema } from "./errors.js";

const approvalEmailFields = {
  enabled: z
    .boolean()
    .describe(
      "Whether the member gets an email when a run of theirs waits for approval: the application's name and a link, never its material. Off by default.",
    ),
};

const approvalEmailSchema = z.object(approvalEmailFields).meta({ id: "MemberApprovalEmail" });

const ownerTokenNote =
  "Owner-token mode has no members and sends no email, so the route answers 404 there.";

/** The caller's own choice of an email when a run waits for approval (#3409). */
export function registerApprovalEmailRoutes(
  parent: FastifyInstance,
  memberSettings: MemberSettingsStore,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/v1/me/approval-email",
    {
      schema: {
        summary: "Read whether the caller gets an email when a run waits for approval",
        description: ownerTokenNote,
        response: { 200: approvalEmailSchema, 401: apiErrorSchema, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const { caller } = request;
      if (caller === undefined) {
        return reply.code(401).send(apiError("unauthorized", "A credential is required."));
      }
      if (caller.kind !== "member") {
        return reply.code(404).send(apiError("not_found", "No such route."));
      }
      const enabled = await memberSettings.readApprovalEmail({
        organisationId: caller.tenantId,
        memberId: caller.memberId,
      });
      return { enabled };
    },
  );

  app.put(
    "/v1/me/approval-email",
    {
      schema: {
        summary: "Turn the caller's approval email on or off",
        description: ownerTokenNote,
        body: z.strictObject(approvalEmailFields),
        response: {
          200: approvalEmailSchema,
          400: apiErrorSchema,
          401: apiErrorSchema,
          404: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { caller } = request;
      if (caller === undefined) {
        return reply.code(401).send(apiError("unauthorized", "A credential is required."));
      }
      if (caller.kind !== "member") {
        return reply.code(404).send(apiError("not_found", "No such route."));
      }
      const { enabled } = request.body;
      try {
        await memberSettings.saveApprovalEmail({
          organisationId: caller.tenantId,
          memberId: caller.memberId,
          enabled,
        });
      } catch (error) {
        if (error instanceof TenantDirectoryError && error.code === "member_not_found") {
          return reply.code(404).send(apiError("not_found", "No such member."));
        }
        throw error;
      }
      return { enabled };
    },
  );
}
