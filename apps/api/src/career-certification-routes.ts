import {
  CareerCertificationsError,
  type CareerCertificationsErrorCode,
  type CareerCertificationsService,
  type CareerCertificationView,
} from "@draft-loop/application/career-certifications";
import {
  maximumCertificationFileBytes,
  maximumCertificationsPerFile,
} from "@draft-loop/ingestion/certification-file";
import { careerCertificationSchema } from "@draft-loop/schemas/career-certifications";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { apiError, apiErrorSchema } from "./errors.js";
import { previewSchema } from "./preview-schema.js";

/**
 * The certifications a person imports from their own badge files or LinkedIn list (#4229). The
 * file is read here, without a model and without asking any address it holds.
 */
export const careerCertificationsPath = "/v1/workspaces/:workspaceId/career-certifications";

/** Takes certifications the person typed or checked (#4358). */
export const careerCertificationEntriesPath = `${careerCertificationsPath}/entries`;
/** Says what a certificate in PDF seems to state, without saving it (#4358). */
export const careerCertificationPdfPath = `${careerCertificationsPath}/pdf`;

export interface CareerCertificationRoutesOptions {
  readonly certifications: PreviewableCertifications;
  readonly workspaceRoot: (workspaceId: string) => string;
}

/** The service, and whether only listed organisations see the feature for now. */
export type PreviewableCertifications = CareerCertificationsService & { readonly preview?: true };

const params = z.strictObject({ workspaceId: z.string().min(1) });

const entrySchema = careerCertificationSchema.omit({ factIds: true, takenOut: true }).extend({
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
  .object({ certifications: z.array(entrySchema), preview: previewSchema })
  .meta({ id: "CareerCertifications" });
const importSchema = z
  .object({
    certifications: z.array(entrySchema),
    preview: previewSchema,
    imported: z.object({
      added: z.number().int(),
      completed: z.number().int().describe("Already in the profile, and given dates it lacked."),
      unchanged: z.number().int().describe("Already there, with nothing to add."),
      skipped: z.number().int().describe("Lines of the file without a name."),
    }),
  })
  .meta({ id: "CareerCertificationsImport" });

const givenShape = careerCertificationSchema.pick({
  kind: true,
  name: true,
  issuer: true,
  issuedOn: true,
  expiresOn: true,
  url: true,
  credentialId: true,
});
const pdfSchema = z
  .object({
    certificate: z
      .enum(["yes", "unclear", "no"])
      .describe(
        "Whether the file looks like a certificate. unclear: its text cannot be read. no: slides, a guide or a score report.",
      ),
    guess: givenShape.partial().describe("What it seems to say. The person checks it first."),
    fileDate: z.string().optional().describe("The day the file was made, not the certificate's."),
  })
  .meta({ id: "CertificatePdf" });

const view = (entries: readonly CareerCertificationView[]) =>
  entries.map(({ factIds: _, takenOut: __, ...entry }) => ({
    ...entry,
    disagrees: entry.disagrees === true,
  }));

/** Stands in on a server without the feature: its routes answer that they are not available. */
export class CareerCertificationsOffError extends Error {
  override readonly name = "CareerCertificationsOffError";
}
const offError = () =>
  new CareerCertificationsOffError("Importing certifications is not available on this server.");
const off = async (): Promise<never> => {
  throw offError();
};
export const noCareerCertifications: CareerCertificationsService = {
  list: off,
  importFile: off,
  readPdf: () => {
    throw offError();
  },
  addGiven: off,
  include: off,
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
  const answer = async (root: string) => ({
    certifications: view(await certifications.list(root)),
    ...(certifications.preview === true ? { preview: true as const } : {}),
  });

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
        return await answer(root);
      } catch (error) {
        return refuse(reply, error);
      }
    },
  );

  app.put(
    careerCertificationsPath,
    {
      schema: {
        summary: "Take an imported certification out of the profile, or put it back",
        description:
          "Changes the career profile as one new version. Taking one out removes only what the import added, and importing it again does not put it back. Answers with the whole list. Only people may call it.",
        params,
        body: z.strictObject({
          id: careerCertificationSchema.shape.id,
          included: z.boolean(),
        }),
        response: { 200: viewSchema, ...errors },
      },
    },
    async (request, reply) => {
      try {
        const root = workspaceRoot(request.params.workspaceId);
        await certifications.include(root, request.body.id, request.body.included);
        return await answer(root);
      } catch (error) {
        return refuse(reply, error);
      }
    },
  );

  app.post(
    careerCertificationEntriesPath,
    {
      schema: {
        summary: "Add certifications the person typed or checked",
        description:
          "Adds each one to the newest career profile, through the same duplicate check as an import: one the profile already names gains the dates it lacks, and one the person had taken out comes back. A link is kept and never opened. 409 no_profile without a career profile; in sign-in mode, 409 storage_consent_required without the record's material storage consent. Only people may call it.",
        params,
        body: z.strictObject({
          certifications: z.array(givenShape).min(1).max(maximumCertificationsPerFile),
        }),
        response: { 200: importSchema, ...errors },
      },
    },
    async (request, reply) => {
      try {
        const { workspaceId } = request.params;
        const root = workspaceRoot(workspaceId);
        const imported = await certifications.addGiven(root, request.body.certifications);
        request.log.info({ workspaceId, ...imported }, "certifications added by the person");
        return { ...(await answer(root)), imported };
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
          return { ...(await answer(root)), imported };
        } catch (error) {
          return refuse(reply, error);
        }
      },
    );
    upload.post(
      careerCertificationPdfPath,
      {
        bodyLimit,
        schema: {
          summary: "Read what a certificate in PDF seems to say",
          description:
            "Send the PDF itself as the request body. Answers whether it looks like a certificate and its likely name, issuer, dates and link, for the person to check and send to the entries route. Nothing is saved, no model is called and no address in the file is requested. Only people may call it.",
          consumes: ["application/octet-stream"],
          params,
          body: z.unknown().meta({ type: "string", format: "binary" }),
          response: { 200: pdfSchema, ...errors },
        },
      },
      async (request, reply) => {
        if (!Buffer.isBuffer(request.body)) {
          return reply
            .code(415)
            .send(apiError("unsupported_media_type", "Send the file as the request body."));
        }
        try {
          return certifications.readPdf(new Uint8Array(request.body));
        } catch (error) {
          return refuse(reply, error);
        }
      },
    );
  });
}
