import {
  CareerCertificationsError,
  type CareerCertificationsErrorCode,
  type CareerCertificationsService,
  type CareerCertificationView,
} from "@draft-loop/application/career-certifications";
import { maximumCertificationFileBytes } from "@draft-loop/ingestion/certification-file";
import { careerCertificationSchema } from "@draft-loop/schemas/career-certifications";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { apiError, apiErrorSchema } from "./errors.js";

/**
 * The certifications a person imports from their own badge files or LinkedIn list (#4229). The
 * file is read here, without a model and without asking any address it holds.
 */
export const careerCertificationsPath = "/v1/workspaces/:workspaceId/career-certifications";

export interface CareerCertificationRoutesOptions {
  readonly certifications: CareerCertificationsService;
  readonly workspaceRoot: (workspaceId: string) => string;
}

const params = z.strictObject({ workspaceId: z.string().min(1) });

const entrySchema = careerCertificationSchema.omit({ factIds: true, takenOut: true }).extend({
  keepExpired: z
    .boolean()
    .describe("Whether new CVs may still name it after it expired, with its dates."),
  held: careerCertificationSchema.shape.held.describe(
    "added: a new fact. completed: a certification the profile had gained its dates. listed: the profile already names it and nothing was added.",
  ),
  disagrees: z
    .boolean()
    .describe("Whether the profile gives another year than the file. Nothing was changed then."),
  inProfile: z.boolean().describe("Whether the career profile holds it now."),
  expired: z.boolean().describe("Whether its last valid day has passed."),
});
const viewSchema = z
  .object({ certifications: z.array(entrySchema) })
  .meta({ id: "CareerCertifications" });
const importSchema = z
  .object({
    certifications: z.array(entrySchema),
    imported: z.object({
      added: z.number().int(),
      completed: z.number().int().describe("Already in the profile, and given dates it lacked."),
      unchanged: z.number().int().describe("Already there, with nothing to add."),
      skipped: z.number().int().describe("Lines of the file without a name."),
    }),
  })
  .meta({ id: "CareerCertificationsImport" });

const view = (entries: readonly CareerCertificationView[]) =>
  entries.map(({ factIds: _, takenOut: __, ...entry }) => ({
    ...entry,
    disagrees: entry.disagrees === true,
    keepExpired: entry.keepExpired === true,
  }));

/** Stands in on a server without the feature: its routes answer that they are not available. */
export class CareerCertificationsOffError extends Error {
  override readonly name = "CareerCertificationsOffError";
}
const off = async (): Promise<never> => {
  throw new CareerCertificationsOffError(
    "Importing certifications is not available on this server.",
  );
};
export const noCareerCertifications: CareerCertificationsService = {
  list: off,
  importFile: off,
  include: off,
  keepExpired: off,
};

const errors = {
  400: apiErrorSchema,
  404: apiErrorSchema,
  409: apiErrorSchema,
  413: apiErrorSchema,
  415: apiErrorSchema,
  422: apiErrorSchema,
};
const statuses: Partial<Record<CareerCertificationsErrorCode, 404 | 409>> = {
  certification_not_found: 404,
  no_profile: 409,
  too_many_certifications: 409,
};

function refuse(reply: FastifyReply, error: unknown) {
  if (error instanceof CareerCertificationsOffError) {
    return reply.code(404).send(apiError("certifications_off", error.message));
  }
  if (error instanceof CareerCertificationsError) {
    return reply.code(statuses[error.code] ?? 422).send(apiError(error.code, error.message));
  }
  throw error;
}

export function registerCareerCertificationRoutes(
  parent: FastifyInstance,
  { certifications, workspaceRoot }: CareerCertificationRoutesOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();

  app.get(
    careerCertificationsPath,
    {
      schema: {
        summary: "List the certifications imported from the person's files",
        description:
          "Each certification with its issuer, dates and link as the file states them, whether the career profile holds it and whether it has expired. Redakloop does not ask the issuer to confirm it. 404 certifications_off on a server without the feature.",
        params,
        response: { 200: viewSchema, ...errors },
      },
    },
    async (request, reply) => {
      try {
        const root = workspaceRoot(request.params.workspaceId);
        return { certifications: view(await certifications.list(root)) };
      } catch (error) {
        return refuse(reply, error);
      }
    },
  );

  app.put(
    careerCertificationsPath,
    {
      schema: {
        summary: "Take an imported certification out of the profile, or keep an expired one in CVs",
        description:
          "included changes the career profile as one new version. Taking one out removes only what the import added, and importing it again does not put it back. keepExpired lets new CVs name a certification after it expired, with its dates; without it they leave it out. Answers with the whole list. Only people may call it.",
        params,
        body: z.union([
          z.strictObject({ id: careerCertificationSchema.shape.id, included: z.boolean() }),
          z.strictObject({ id: careerCertificationSchema.shape.id, keepExpired: z.boolean() }),
        ]),
        response: { 200: viewSchema, ...errors },
      },
    },
    async (request, reply) => {
      try {
        const root = workspaceRoot(request.params.workspaceId);
        const { body } = request;
        if ("included" in body) await certifications.include(root, body.id, body.included);
        else await certifications.keepExpired(root, body.id, body.keepExpired);
        return { certifications: view(await certifications.list(root)) };
      } catch (error) {
        return refuse(reply, error);
      }
    },
  );

  // The upload's own parser lives in a child context, so every other route keeps parsing JSON.
  void app.register(async (scope) => {
    const upload = scope.withTypeProvider<ZodTypeProvider>();
    const bodyLimit = maximumCertificationFileBytes;
    upload.removeAllContentTypeParsers();
    upload.addContentTypeParser(
      "application/octet-stream",
      { parseAs: "buffer", bodyLimit },
      (_request, body, done) => done(null, body),
    );
    upload.post(
      careerCertificationsPath,
      {
        bodyLimit,
        schema: {
          summary: "Import certifications from a badge file or a LinkedIn list",
          description:
            "Send the file itself as the request body: an Open Badges file (JSON, or a PNG that holds one), or the Certifications.csv of a LinkedIn data export. Its content decides what it is. New certifications enter the newest career profile at once; one the profile already names gains the dates it lacks. No model is called and no address in the file is requested. 422 file_* says why a file cannot be read, 409 no_profile that there is no career profile yet; in sign-in mode, 409 storage_consent_required without the record's material storage consent. Only people may call it.",
          consumes: ["application/octet-stream"],
          params,
          body: z.unknown().meta({ type: "string", format: "binary" }),
          response: { 200: importSchema, ...errors },
        },
      },
      async (request, reply) => {
        if (!Buffer.isBuffer(request.body)) {
          return reply
            .code(415)
            .send(apiError("unsupported_media_type", "Send the file as the request body."));
        }
        try {
          const { workspaceId } = request.params;
          const root = workspaceRoot(workspaceId);
          const imported = await certifications.importFile(root, new Uint8Array(request.body));
          request.log.info({ workspaceId, ...imported }, "certifications imported");
          return { certifications: view(await certifications.list(root)), imported };
        } catch (error) {
          return refuse(reply, error);
        }
      },
    );
  });
}
