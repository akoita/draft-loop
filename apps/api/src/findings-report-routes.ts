import type { ApplicationService } from "@draft-loop/application";
import {
  draftVersionChanges,
  draftVersionMarkdown,
  draftVersions,
} from "@draft-loop/review-state/draft-versions";
import { roundDrafts } from "@draft-loop/review-state/finding-follow-up";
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
import { type ZipFile, zipStream } from "./zip-stream.js";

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
      const read = await readReport(options, workspaceId, runId);
      if (read === undefined) return reply.code(404).send(apiError("not_found", "No such run."));
      const { report } = read;
      const { format } = request.query;
      reply.header("cache-control", "no-store");
      if (format === "json") return report;
      const extension = format === "markdown" ? "md" : "csv";
      reply.header("content-type", contentTypes[format]);
      reply.header("content-disposition", `attachment; filename="findings-${runId}.${extension}"`);
      return format === "markdown" ? findingsReportMarkdown(report) : findingsReportCsv(report);
    },
  );
  app.get(
    "/v1/workspaces/:workspaceId/runs/:runId/analysis",
    {
      schema: {
        summary: "Download a run for analysis as one zip",
        description:
          "Every draft version the writer produced as Markdown, what changed between consecutive versions, and the findings report as Markdown, CSV and JSON, as they stand now. Each draft is marked as not approved; the person's edits, which apply at approval, are not in it. 404 for an unknown run.",
        params,
        response: {
          200: z.any().describe("The bundle, as application/zip."),
          400: apiErrorSchema,
          404: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { workspaceId, runId } = request.params;
      const read = await readReport(options, workspaceId, runId);
      if (read === undefined) return reply.code(404).send(apiError("not_found", "No such run."));
      const { report, snapshot } = read;
      const versions = draftVersions(snapshot);
      const encoder = new TextEncoder();
      const files: ZipFile[] = [
        { path: "README.md", content: encoder.encode(bundleReadme(runId, report.generatedAt)) },
        { path: "findings-report.md", content: encoder.encode(findingsReportMarkdown(report)) },
        { path: "findings.csv", content: encoder.encode(findingsReportCsv(report)) },
        {
          path: "findings-report.json",
          content: encoder.encode(`${JSON.stringify(report, null, 2)}\n`),
        },
        ...versions.map((version) => ({
          path: `drafts/v${version.version}.md`,
          content: encoder.encode(draftVersionMarkdown(version, runId)),
        })),
      ];
      for (let index = 1; index < versions.length; index += 1) {
        const before = versions[index - 1];
        const after = versions[index];
        if (before === undefined || after === undefined) continue;
        files.push({
          path: `changes/v${before.version}-to-v${after.version}.diff`,
          content: encoder.encode(draftVersionChanges(before, after)),
        });
      }
      async function* each(): AsyncIterable<ZipFile> {
        yield* files;
      }
      return reply
        .header("content-type", "application/zip")
        .header("content-disposition", `attachment; filename="analysis-${runId}.zip"`)
        .header("cache-control", "no-store")
        .send(zipStream(each(), new Date(report.generatedAt)));
    },
  );
}

function bundleReadme(runId: string, generatedAt: string): string {
  return [
    `# Run ${runId} for analysis`,
    "",
    `Made at ${generatedAt}. Nothing here is approved: the drafts are the versions the writer produced, without your edits, and the findings are as they stood then.`,
    "",
    "- `findings-report.md`, `findings.csv`, `findings-report.json`: every round's findings, decisions and coverage.",
    "- `drafts/vN.md`: each draft version.",
    "- `changes/vA-to-vB.diff`: what changed between two versions, block by block.",
    "",
  ].join("\n");
}

/** The run's report and snapshot, after the workspace access check; undefined for no such run. */
async function readReport(
  options: FindingsReportRoutesOptions,
  workspaceId: string,
  runId: string,
) {
  const root = options.workspaceRoot(workspaceId);
  // Refuses a workspace that is not the caller's before the run's history is read.
  await options.service.readWorkspace(root);
  const record = await options.service.readRunRecord?.({ root, runId });
  const snapshot = record === undefined ? undefined : await options.service.status({ root, runId });
  if (record === undefined || snapshot === undefined) return undefined;
  const requirements = await options.service.readRunRequirements?.({ root, runId });
  const texts = new Map((requirements ?? []).map(({ id, text }) => [id, text]));
  const report = buildFindingsReport({
    record,
    run: { state: snapshot.state, round: snapshot.round, updatedAt: snapshot.updatedAt },
    models: await options.service.readRunModels?.({ root, runId }),
    requirements,
    coverage: reviewCoverage(snapshot, texts),
    evidence: await options.service.readRunRequirementEvidence?.({ root, runId }),
    drafts: roundDrafts(snapshot),
    generatedAt: (options.now?.() ?? new Date()).toISOString(),
  });
  return { report, snapshot };
}
