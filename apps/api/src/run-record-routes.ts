import type { ApplicationService } from "@draft-loop/application";
import { runRecordSchema } from "@draft-loop/schemas/run-record";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { apiError, apiErrorSchema } from "./errors.js";

export interface RunRecordRoutesOptions {
  readonly service: Pick<ApplicationService, "readWorkspace" | "readRunRecord">;
  readonly workspaceRoot: (workspaceId: string) => string;
}

const identifier = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u, "must be a safe identifier");

const params = z.strictObject({ workspaceId: identifier, runId: identifier });

/**
 * What a run recorded about how it worked (#3391): its application plan, each round's findings
 * and its prompt versions. The workspace access hooks apply as on every workspace route, so it is
 * read by whoever can read the run. An agent token reaches it only if its scopes list the route.
 */
export function registerRunRecordRoutes(
  parent: FastifyInstance,
  options: RunRecordRoutesOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  app.get(
    "/v1/workspaces/:workspaceId/runs/:runId/record",
    {
      schema: {
        summary: "Read the plan, each round's findings and the prompt versions of a run",
        description:
          "What the run recorded about how it worked: the application plan the draft followed with its review, the findings of every round with the person's decision on each, and the prompt versions of the writer and the critic. A part the run did not record is `null` or empty. 404 for an unknown run.",
        params,
        response: {
          200: runRecordSchema.meta({ id: "RunRecord" }),
          400: apiErrorSchema,
          404: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { workspaceId, runId } = request.params;
      const root = options.workspaceRoot(workspaceId);
      // Refuses a workspace that is not the caller's before the run's history is read.
      await options.service.readWorkspace(root);
      const record = await options.service.readRunRecord?.({ root, runId });
      if (record === undefined) {
        return reply.code(404).send(apiError("not_found", "No such run."));
      }
      return record;
    },
  );
}
