import {
  applyPullRequestSensitivityDefaults,
  type HostedKnowledgeIntake,
  type HostedKnowledgeSourceView,
  type HostedSensitivityRules,
  hostedKnowledgeSourceMediaTypes,
  normalizeHostedUpload,
} from "@draft-loop/application";
import { pullRequestListMediaTypes } from "@draft-loop/ingestion/pull-request-list";
import type { CandidateKnowledgeBaseRecord } from "@draft-loop/storage";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import type { ContentScreeningHooks } from "./content-screening-routes.js";
import { screeningOutcomeSchema } from "./content-screening-views.js";
import { apiError, apiErrorSchema } from "./errors.js";
import type { KnowledgeOwnership } from "./knowledge-access.js";

/** What an upload may be sent as: a source file, or a pull request list in JSON or CSV. */
const uploadMediaTypes = [...hostedKnowledgeSourceMediaTypes, ...pullRequestListMediaTypes];

export interface KnowledgeRoutesOptions {
  /** The tenant's knowledge intake, bound to its one store and its blob prefix. */
  readonly intake: HostedKnowledgeIntake;
  /** Each base's owning candidate record, in sign-in mode; without it bases are tenant-wide. */
  readonly ownership?: KnowledgeOwnership;
  /** Injection screening of each stored upload; without it uploads are not screened. */
  readonly screening?: Pick<ContentScreeningHooks, "screenUpload">;
  /** The base's sensitivity rules; an imported pull request list adds its defaults (#2262). */
  readonly sensitivityRules?: Pick<HostedSensitivityRules, "list" | "add">;
}

const identifierSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u, "must be a safe identifier");

const knowledgeBaseParams = z.strictObject({ knowledgeBaseId: identifierSchema });

/** A file's name to show; never a path, so no separators and no control characters. */
const uploadQuery = z.strictObject({
  name: z
    .string()
    .min(1)
    .max(200)
    .refine(
      (name) => ![...name].some((character) => character < " " || "\u007f/\\".includes(character)),
      "must be a file name without a path",
    )
    .describe("The file's name, shown in source lists and evidence references."),
  replaceSameName: z
    .enum(["true", "false"])
    .optional()
    .describe(
      "With true, the file becomes the next version of the base's source with the same name and media type, if it has one: runs read the new version, and the older one stays downloadable. Without it, a file is always a new source.",
    ),
});

const workspaceIdDescription =
  "The candidate record the base belongs to: required in sign-in mode, where only callers who reach the record reach the base. Owner-token mode keeps every base tenant-wide and ignores it.";

const createKnowledgeBaseBody = z.strictObject({
  displayName: z.string().trim().min(1).max(200),
  description: z.string().max(2_000).optional(),
  workspaceId: identifierSchema.optional().describe(workspaceIdDescription),
});

const listKnowledgeBasesQuery = z.object({
  workspaceId: identifierSchema
    .optional()
    .describe(
      "In sign-in mode, only the bases this candidate record owns. Owner-token mode ignores it.",
    ),
});

export const knowledgeBaseViewSchema = z
  .object({
    id: z.string(),
    displayName: z.string(),
    description: z.string(),
    state: z.string(),
    createdAt: z.string(),
    archivedAt: z.string().nullable(),
  })
  .meta({ id: "KnowledgeBase" });

function knowledgeBaseView(record: CandidateKnowledgeBaseRecord) {
  return {
    id: record.id,
    displayName: record.displayName,
    description: record.description,
    state: record.state,
    createdAt: record.createdAt,
    archivedAt: record.archivedAt,
  };
}

export const knowledgeSourceViewSchema = z
  .object({
    id: z.string(),
    knowledgeBaseId: z.string(),
    displayName: z.string(),
    kind: z.string(),
    versionId: z.string(),
    mediaType: z.string(),
    sizeBytes: z.number().int(),
    checksum: z.string().describe("Lowercase hex SHA-256 of the file."),
    createdAt: z.string().describe("When this version of the source was added."),
    previousVersions: z
      .array(
        z.object({
          versionId: z.string(),
          sizeBytes: z.number().int(),
          createdAt: z.string(),
        }),
      )
      .optional()
      .describe("The versions this file replaced, newest first; absent when it replaced none."),
    screening: screeningOutcomeSchema
      .optional()
      .describe("Injection screening of the uploaded file; present on upload when it is on."),
  })
  .meta({ id: "KnowledgeSource" });

/** A source's identity and its latest file's metadata; never its content or where it is stored. */
export function knowledgeSourceView({
  source,
  latestVersion,
  previousVersions,
}: HostedKnowledgeSourceView) {
  return {
    id: source.id,
    knowledgeBaseId: source.knowledgeBaseId,
    displayName: source.displayName,
    kind: source.kind,
    versionId: latestVersion.id,
    mediaType: latestVersion.mediaType,
    sizeBytes: latestVersion.sizeBytes,
    checksum: latestVersion.checksum,
    createdAt: latestVersion.createdAt,
    ...(previousVersions === undefined
      ? {}
      : {
          previousVersions: previousVersions.map(({ id, sizeBytes, createdAt }) => ({
            versionId: id,
            sizeBytes,
            createdAt,
          })),
        }),
  };
}

/**
 * The tenant's knowledge bases and their sources (ADR 0011, D11). The tenant's one store is created
 * with its first knowledge base; a client never names a store or a storage location.
 */
export function registerKnowledgeRoutes(
  parent: FastifyInstance,
  options: KnowledgeRoutesOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  const { intake, ownership, screening } = options;

  app.post(
    "/v1/knowledge-bases",
    {
      schema: {
        summary: "Create a knowledge base for candidate sources",
        body: createKnowledgeBaseBody,
        response: { 201: knowledgeBaseViewSchema, 400: apiErrorSchema, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const { displayName, description, workspaceId } = request.body;
      const record = await intake.createKnowledgeBase({
        displayName,
        ...(description === undefined ? {} : { description }),
      });
      if (ownership !== undefined && workspaceId !== undefined) {
        await ownership.setOwner(request, record.id, workspaceId);
      }
      return reply.code(201).send(knowledgeBaseView(record));
    },
  );

  app.get(
    "/v1/knowledge-bases",
    {
      schema: {
        summary: "List the knowledge bases the caller can reach",
        description:
          "With `workspaceId`, only the bases that candidate record owns, in both modes. Without it, owner-token mode lists every base of the tenant; in sign-in mode, owners and admins see every base, and a member sees the bases their assigned candidate records own.",
        querystring: listKnowledgeBasesQuery,
        response: {
          200: z.object({ knowledgeBases: z.array(knowledgeBaseViewSchema) }),
          400: apiErrorSchema,
        },
      },
    },
    async (request) => {
      const listable = await ownership?.listable(request, request.query.workspaceId);
      const bases = await intake.listKnowledgeBases();
      return {
        knowledgeBases: bases
          .filter(({ id }) => listable === undefined || listable.has(id))
          .map(knowledgeBaseView),
      };
    },
  );

  app.get(
    "/v1/knowledge-bases/:knowledgeBaseId/sources",
    {
      schema: {
        summary: "List a knowledge base's sources with their latest file's metadata",
        params: knowledgeBaseParams,
        response: {
          200: z.object({ sources: z.array(knowledgeSourceViewSchema) }),
          400: apiErrorSchema,
          404: apiErrorSchema,
        },
      },
    },
    async (request) => ({
      sources: (await intake.listSources(request.params.knowledgeBaseId)).map(knowledgeSourceView),
    }),
  );

  // The upload's own parsers live in a child context, so every other route keeps parsing JSON.
  void app.register(async (scope) => {
    const upload = scope.withTypeProvider<ZodTypeProvider>();
    upload.removeAllContentTypeParsers();
    upload.addContentTypeParser(
      uploadMediaTypes,
      { parseAs: "buffer", bodyLimit: intake.maxSourceBytes },
      (_request, body, done) => done(null, body),
    );
    upload.post(
      "/v1/knowledge-bases/:knowledgeBaseId/sources",
      {
        bodyLimit: intake.maxSourceBytes,
        schema: {
          summary: "Upload a candidate source file",
          description: `Send the file itself as the request body, with its media type as the Content-Type: ${uploadMediaTypes.join(", ")}. A JSON or CSV file must be a pull request list the person exported (title, body, closedAt, url and repository per entry, as \`gh search prs --json\` prints); it is stored as Markdown with one heading per pull request. The type is checked against the file's signature; the file is stored, and its text is read only to screen it. In sign-in mode the base's candidate record needs a current material storage consent (409 storage_consent_required). The same bytes in the same knowledge base answer 200 with the existing source, so a retry is safe. After the file is stored its text is screened for prompt injection; the answer's screening shows the verdict and signal codes, never a quote. A flagged or unscreened file is quarantined: a run that would use it is refused (409 material_quarantined) until an owner or admin releases it.`,
          consumes: uploadMediaTypes,
          params: knowledgeBaseParams,
          querystring: uploadQuery,
          body: z.unknown().meta({ type: "string", format: "binary" }),
          response: {
            200: knowledgeSourceViewSchema,
            201: knowledgeSourceViewSchema,
            400: apiErrorSchema,
            404: apiErrorSchema,
            409: apiErrorSchema,
            413: apiErrorSchema,
            415: apiErrorSchema,
          },
        },
      },
      async (request, reply) => {
        if (!Buffer.isBuffer(request.body)) {
          return reply
            .code(415)
            .send(apiError("unsupported_media_type", "Send the file as the request body."));
        }
        const declared = (request.headers["content-type"] ?? "").split(";")[0]?.trim() ?? "";
        // A pull request list becomes the Markdown it is stored, and screened, as (#2261).
        const { mediaType, bytes, pullRequestRepositories } = normalizeHostedUpload({
          mediaType: declared.toLowerCase(),
          bytes: new Uint8Array(request.body),
        });
        const added = await intake.addFileSource({
          knowledgeBaseId: request.params.knowledgeBaseId,
          displayName: request.query.name,
          mediaType,
          bytes,
          ...(request.query.replaceSameName === "true" ? { replaceSameName: true } : {}),
        });
        // Before any run can use it: each imported repository starts sensitive.
        if (pullRequestRepositories !== undefined && options.sensitivityRules !== undefined) {
          await applyPullRequestSensitivityDefaults(
            options.sensitivityRules,
            request.params.knowledgeBaseId,
            pullRequestRepositories,
          );
        }
        // After the file is stored, so its ids exist; a screener's failure is the result's
        // verdict, never the upload's.
        const screened = await screening?.screenUpload(request, {
          knowledgeBaseId: request.params.knowledgeBaseId,
          sourceId: added.source.id,
          sourceVersionId: added.latestVersion.id,
          name: request.query.name,
          mediaType,
          bytes,
        });
        return reply.code(added.created ? 201 : 200).send({
          ...knowledgeSourceView(added),
          ...(screened === undefined ? {} : { screening: screened }),
        });
      },
    );
  });
}
