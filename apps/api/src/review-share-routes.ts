import type { ApplicationService } from "@draft-loop/application";
import { buildSharedReview } from "@draft-loop/review-state/shared-review";
import {
  type ReviewShareAudience,
  type ReviewShareOptions,
  reviewShareAudiences,
  reviewShareDays,
  reviewShareEmailSchema,
  reviewShareMaxEmails,
  reviewShareOptionsSchema,
  reviewShareTokenSchema,
  type SharedReview,
  sharedReviewSchema,
} from "@draft-loop/schemas/review-share";
import { verifiedSignInEmail } from "@draft-loop/storage/tenant-directory";
import type { ReviewShareStore, StoredReviewShare } from "@draft-loop/storage-postgres";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { apiError, apiErrorSchema } from "./errors.js";
import { runApplicationName } from "./export-routes.js";

export interface ReviewShareRoutesOptions {
  readonly service: ApplicationService;
  readonly workspaceRoot: (workspaceId: string) => string;
  /** A tenant's shared reviews. */
  readonly reviewSharesFor: (tenantId: string) => ReviewShareStore;
}

const identifier = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u, "must be a safe identifier");
const params = z.strictObject({ workspaceId: identifier, runId: identifier });

const audienceSchema = z.enum(reviewShareAudiences);
const daysSchema = z.literal([...reviewShareDays]);
const emailsSchema = z
  .array(reviewShareEmailSchema)
  .max(reviewShareMaxEmails)
  .transform((emails) => [...new Set(emails)]);
const versionSchema = z.number().int().positive();

const copySchema = sharedReviewSchema.meta({ id: "SharedReview" });

const shareSchema = z
  .object({
    token: z.string().describe("The secret part of the link; the web opens /#shared=TOKEN."),
    audience: audienceSchema,
    emails: z.array(z.string()),
    options: reviewShareOptionsSchema,
    version: versionSchema.describe("The draft version readers see."),
    copiedAt: z.string(),
    expiresAt: z.string(),
  })
  .meta({ id: "ReviewShare" });

const shareStateSchema = z
  .object({
    share: shareSchema.nullable().describe("Null while the review is not shared."),
    currentVersion: versionSchema
      .nullable()
      .describe("The draft version under review now; null before the first draft."),
  })
  .meta({ id: "ReviewShareState" });

const previewBody = z.strictObject({ options: reviewShareOptionsSchema });

const publishBody = z.strictObject({
  version: versionSchema.describe("The version the person previewed; another one answers 409."),
  audience: audienceSchema,
  emails: emailsSchema.describe("The accounts to share with, by the email they sign in with."),
  options: reviewShareOptionsSchema,
  days: daysSchema
    .optional()
    .describe("Without it a live share keeps its end date and a new one lasts 30 days."),
});

const changeBody = z.strictObject({
  audience: audienceSchema.optional(),
  emails: emailsSchema.optional(),
  days: daysSchema.optional().describe("Restarts the period from now."),
});

const openBody = z.strictObject({ token: z.string().max(128) });

const openedSchema = z
  .object({ review: copySchema, copiedAt: z.string(), expiresAt: z.string() })
  .meta({ id: "OpenedSharedReview" });

const notFound = (what: string) => apiError("not_found", `No such ${what}.`);
const unavailable = apiError("shared_review_unavailable", "This review is not available.");
const errorResponses = { 400: apiErrorSchema, 404: apiErrorSchema };

const signInNote =
  "Only a person signed in to an account shares or opens one: agent tokens are refused, and owner-token mode, which has no other accounts, answers 404.";

function shareView(share: StoredReviewShare): z.infer<typeof shareSchema> {
  return {
    token: share.token,
    audience: share.audience,
    emails: [...share.emails],
    options: share.copy.shows,
    version: share.copy.version,
    copiedAt: share.copiedAt,
    expiresAt: share.expiresAt,
  };
}

/** The member behind the request, by their own sign-in; an agent acting for them is none. */
function signedInMember(request: FastifyRequest) {
  const { caller, signInIdentity } = request;
  if (caller?.kind !== "member" || signInIdentity === undefined) return undefined;
  if (request.agentToken !== undefined) return undefined;
  return { ...caller, email: verifiedSignInEmail(signInIdentity) };
}

/** Naming nobody while sharing with selected accounts would make a link no one can open. */
function namesNobody(audience: ReviewShareAudience, emails: readonly string[]): boolean {
  return audience === "selected" && emails.length === 0;
}

const nobodyNamed = apiError("no_reader_named", "Add at least one account to share with.");

/**
 * Read-only sharing of a run's review with other accounts. The owner's routes sit under the
 * workspace, so the record access hook has confined their caller; they store a frozen, filtered
 * copy. A reader opens the copy by its link alone and never enters the owner's tenant. The link's
 * secret travels in request bodies, not in addresses, so request logs never hold it.
 */
export function registerReviewShareRoutes(
  parent: FastifyInstance,
  options: ReviewShareRoutesOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  const { service, workspaceRoot, reviewSharesFor } = options;

  const readDraft = async (workspaceId: string, runId: string) => {
    const root = workspaceRoot(workspaceId);
    const review = await service.readRunReview?.({ root, runId });
    return review === undefined ? undefined : { root, review, draft: review.draft };
  };
  const buildCopy = async (
    { root, review, draft }: NonNullable<Awaited<ReturnType<typeof readDraft>>>,
    runId: string,
    shows: ReviewShareOptions,
  ): Promise<SharedReview | undefined> =>
    draft === null
      ? undefined
      : buildSharedReview({
          review,
          draft,
          job: await runApplicationName(service, root, runId),
          shows,
        });

  const sharePath = "/v1/workspaces/:workspaceId/runs/:runId/share";

  app.get(
    sharePath,
    {
      schema: {
        summary: "Read how a review is shared",
        description: `The live share of the run's review, if any, and the version under review now. ${signInNote}`,
        params,
        response: { 200: shareStateSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const member = signedInMember(request);
      if (member === undefined) return reply.code(404).send(notFound("route"));
      const { workspaceId, runId } = request.params;
      const read = await readDraft(workspaceId, runId);
      if (read === undefined) return reply.code(404).send(notFound("run"));
      const share = await reviewSharesFor(member.tenantId).find({ workspaceId, runId });
      reply.header("cache-control", "no-store");
      return {
        share: share === undefined ? null : shareView(share),
        currentVersion: read.draft?.version ?? null,
      };
    },
  );

  app.post(
    `${sharePath}/preview`,
    {
      schema: {
        summary: "Preview a review as a reader would see it",
        description: `Builds the exact copy sharing would store, and stores nothing. ${signInNote}`,
        params,
        body: previewBody,
        response: { 200: copySchema, 409: apiErrorSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      if (signedInMember(request) === undefined) return reply.code(404).send(notFound("route"));
      const { workspaceId, runId } = request.params;
      const read = await readDraft(workspaceId, runId);
      if (read === undefined) return reply.code(404).send(notFound("run"));
      const copy = await buildCopy(read, runId, request.body.options);
      if (copy === undefined) return reply.code(409).send(noDraft);
      reply.header("cache-control", "no-store");
      return copy;
    },
  );

  app.put(
    sharePath,
    {
      schema: {
        summary: "Share a review read-only, or replace the shared copy",
        description: `Stores a frozen copy of the version under review for the chosen accounts and answers its link. A live share keeps its link, and its end date unless days are given, and gets the new copy and people. Later versions and edits are never shared by themselves. ${signInNote}`,
        params,
        body: publishBody,
        response: { 200: shareSchema, 409: apiErrorSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const member = signedInMember(request);
      if (member === undefined) return reply.code(404).send(notFound("route"));
      const { workspaceId, runId } = request.params;
      const { version, audience, emails, options: shows, days } = request.body;
      if (namesNobody(audience, emails)) return reply.code(400).send(nobodyNamed);
      const read = await readDraft(workspaceId, runId);
      if (read === undefined) return reply.code(404).send(notFound("run"));
      const copy = await buildCopy(read, runId, shows);
      if (copy === undefined) return reply.code(409).send(noDraft);
      if (copy.version !== version) {
        return reply
          .code(409)
          .send(apiError("review_version_changed", "The review has a newer version now."));
      }
      const share = await reviewSharesFor(member.tenantId).publish({
        workspaceId,
        runId,
        sharedBy: member.memberId,
        audience,
        emails,
        copy,
        ...(days === undefined ? {} : { days }),
      });
      // Content-free: how wide the share is, never who it names.
      request.log.info(
        { workspaceId, runId, audience, readers: emails.length, version },
        "review shared",
      );
      reply.header("cache-control", "no-store");
      return shareView(share);
    },
  );

  app.patch(
    sharePath,
    {
      schema: {
        summary: "Change who may read a shared review, or until when",
        description: `The shared copy and its link stay as they are. ${signInNote}`,
        params,
        body: changeBody,
        response: { 200: shareSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const member = signedInMember(request);
      if (member === undefined) return reply.code(404).send(notFound("route"));
      const { workspaceId, runId } = request.params;
      const { audience, emails, days } = request.body;
      const shares = reviewSharesFor(member.tenantId);
      const current = await shares.find({ workspaceId, runId });
      if (current === undefined) return reply.code(404).send(notFound("share"));
      if (namesNobody(audience ?? current.audience, emails ?? current.emails)) {
        return reply.code(400).send(nobodyNamed);
      }
      const share = await shares.change({
        workspaceId,
        runId,
        ...(audience === undefined ? {} : { audience }),
        ...(emails === undefined ? {} : { emails }),
        ...(days === undefined ? {} : { days }),
      });
      if (share === undefined) return reply.code(404).send(notFound("share"));
      request.log.info(
        { workspaceId, runId, audience: share.audience, readers: share.emails.length },
        "review share changed",
      );
      reply.header("cache-control", "no-store");
      return shareView(share);
    },
  );

  app.delete(
    sharePath,
    {
      schema: {
        summary: "Stop sharing a review",
        description: `Deletes the shared copy: its link opens nothing from the next request. ${signInNote}`,
        params,
        response: { 204: z.null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      const member = signedInMember(request);
      if (member === undefined) return reply.code(404).send(notFound("route"));
      const { workspaceId, runId } = request.params;
      const stopped = await reviewSharesFor(member.tenantId).stop({ workspaceId, runId });
      if (stopped) request.log.info({ workspaceId, runId }, "review share stopped");
      return reply.code(204).send(null);
    },
  );

  app.post(
    "/v1/shared-reviews/open",
    {
      schema: {
        summary: "Open a review someone shared",
        description: `Answers the frozen copy behind a link when it is shared with the caller's account. An unknown, stopped or expired link and one shared with other accounts all answer the same 404. ${signInNote}`,
        body: openBody,
        response: { 200: openedSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const member = signedInMember(request);
      reply.header("cache-control", "no-store");
      const token = reviewShareTokenSchema.safeParse(request.body.token);
      if (member === undefined || !token.success) return reply.code(404).send(unavailable);
      const found = await reviewSharesFor(member.tenantId).open({
        token: token.data,
        memberId: member.memberId,
        ...(member.email === undefined ? {} : { email: member.email }),
      });
      if (found === undefined) return reply.code(404).send(unavailable);
      return { review: found.copy, copiedAt: found.copiedAt, expiresAt: found.expiresAt };
    },
  );
}

const noDraft = apiError("no_draft", "The run has no draft to share yet.");
