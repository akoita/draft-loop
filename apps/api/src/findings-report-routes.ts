import type { ApplicationService } from "@draft-loop/application";
import {
  buildFindingsReport,
  findingsReportCsv,
  findingsReportMarkdown,
} from "@draft-loop/review-state/findings-report";
import { reviewCoverage } from "@draft-loop/review-state/review-coverage";
import { findingsReportFormats, findingsReportSchema } from "@draft-loop/schemas/findings-report";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { apiError, apiErrorSchema } from "./errors.js";

export interface FindingsReportRoutesOptions {
  readonly service: Pick<
    ApplicationService,
    | "readWorkspace"
    | "readRunRecord"
    | "status"
    | "readRunModels"
    | "readRunRequirements"
    | "readRunRequirementEvidence"
  >;
  readonly workspaceRoot: (workspaceId: string) => string;
  readonly now?: () => Date;
}

const identifier = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u, "must be a safe identifier");

const params = z.strictObject({ workspaceId: identifier, runId: identifier });
const query = z.strictObject({ format: z.enum(findingsReportFormats).default("json") });

const contentTypes = {
  markdown: "text/markdown; charset=utf-8",
  csv: "text/csv; charset=utf-8",
} as const;

/**
 * A run's findings report (#3421) at any moment of the run: every round's findings with the
 * person's decisions, the coverage and the evidence references, as JSON, Markdown or CSV. It is
 * built from reads the review screen already makes and records nothing; no draft text or evidence
 * excerpt is in it. The workspace access hooks apply as on every workspace route.
 */
export function registerFindingsReportRoutes(
  parent: FastifyInstance,
  options: FindingsReportRoutesOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  app.get(
    "/v1/workspaces/:workspaceId/runs/:runId/findings-report",
    {
      schema: {
        summary: "Download a run's findings report",
        description:
          "Every round's findings with the person's decision on each, the latest coverage with evidence references, and the changes between rounds, as they stand now. `format` picks JSON (default), Markdown or CSV (findings rows only). Works while the run is running, paused or done. No draft text and no evidence excerpt. 404 for an unknown run.",
        params,
        querystring: query,
        response: {
          200: z.union([findingsReportSchema.meta({ id: "FindingsReport" }), z.string()]),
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
      const snapshot =
        record === undefined ? undefined : await options.service.status({ root, runId });
      if (record === undefined || snapshot === undefined) {
        return reply.code(404).send(apiError("not_found", "No such run."));
      }
      const requirements = await options.service.readRunRequirements?.({ root, runId });
      const texts = new Map((requirements ?? []).map(({ id, text }) => [id, text]));
      const report = buildFindingsReport({
        record,
        run: { state: snapshot.state, round: snapshot.round, updatedAt: snapshot.updatedAt },
        models: await options.service.readRunModels?.({ root, runId }),
        requirements,
        coverage: reviewCoverage(snapshot, texts),
        evidence: await options.service.readRunRequirementEvidence?.({ root, runId }),
        generatedAt: (options.now?.() ?? new Date()).toISOString(),
      });
      const { format } = request.query;
      reply.header("cache-control", "no-store");
      if (format === "json") return report;
      const extension = format === "markdown" ? "md" : "csv";
      reply.header("content-type", contentTypes[format]);
      reply.header("content-disposition", `attachment; filename="findings-${runId}.${extension}"`);
      return format === "markdown" ? findingsReportMarkdown(report) : findingsReportCsv(report);
    },
  );
}
