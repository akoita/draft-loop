import type { ApplicationService } from "@draft-loop/application";
import {
  ledgerEntryEvidence,
  ledgerEntryUsableInCv,
} from "@draft-loop/application/ledger-entry-evidence";
import { maximumAccomplishmentLedgerTextLength } from "@draft-loop/schemas/accomplishment-ledger";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { apiError, apiErrorSchema } from "./errors.js";
import type { LedgerRoutesOptions } from "./ledger-routes.js";
import { runReviewSchema, runReviewView } from "./review-routes.js";

export interface ReviewAdditionRoutesOptions extends Pick<LedgerRoutesOptions, "workspaceRoot"> {
  readonly service: Pick<
    ApplicationService,
    "readWorkspace" | "readRunReview" | "recordReviewDecision" | "getCanonicalCandidateProfile"
  >;
  readonly ledgers: Pick<LedgerRoutesOptions["ledgers"], "store">;
}

export const reviewAdditionPath =
  "/v1/workspaces/:workspaceId/runs/:runId/additions/:additionId" as const;

const identifierSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u, "must be a safe identifier");
const params = z.strictObject({
  workspaceId: identifierSchema,
  runId: identifierSchema,
  additionId: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u, "must be letters, digits and hyphens"),
});

const body = z.strictObject({
  profileId: z.string().min(1).max(160).describe("The reviewed career profile the entry is in."),
  entryId: z
    .string()
    .min(1)
    .max(160)
    .describe("The accomplishment of that profile's newest ledger the line is built from."),
  afterBlockId: z.string().min(1).max(256).describe("The block of the draft the line follows."),
  text: z
    .string()
    .trim()
    .min(1)
    .max(maximumAccomplishmentLedgerTextLength)
    .describe("The line, in the owner's words."),
});

const responses = {
  200: runReviewSchema,
  400: apiErrorSchema,
  404: apiErrorSchema,
  409: apiErrorSchema,
  422: apiErrorSchema,
};

/**
 * Lines the owner adds to the draft under review from their accomplishment ledger. The line's
 * evidence is read here from the entry it names, never taken from the client. Only people call
 * these routes.
 */
export function registerReviewAdditionRoutes(
  parent: FastifyInstance,
  options: ReviewAdditionRoutesOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  const { service, workspaceRoot, ledgers } = options;

  const review = async (workspaceId: string, runId: string) =>
    service.readRunReview?.({ root: workspaceRoot(workspaceId), runId });

  /** The facts of the profile version the ledger was built from; none when it cannot be read. */
  const profileFacts = async (
    root: string,
    profile: { readonly id: string; readonly version: number } | undefined,
  ) => {
    if (profile === undefined) return [];
    const record = await service.getCanonicalCandidateProfile({
      root,
      profileId: profile.id,
      version: profile.version,
    });
    return record?.profile.facts ?? [];
  };

  app.put(
    reviewAdditionPath,
    {
      schema: {
        summary: "Add a line to the run's current draft from one accomplishment",
        description:
          "Records a line the owner adds after one block of the draft under review, built from one accomplishment of their reviewed career profile; sending the same addition id again replaces its text or its place. The line carries as its evidence the accomplishment's source quotes and, for an inferred field, those of the profile facts it reads from, and the critic has not read it. The review shows it after its block, and approval makes it a bullet of the approved version, on which the final CV checks run. 404 when the profile has no ledger or the ledger has no such entry; 409 entry_not_usable when the entry is marked wrong or kept out of CVs; 409 review_closed when the run is not awaiting approval. Only people may call it.",
        params,
        body,
        response: responses,
      },
    },
    async (request, reply) => {
      const { workspaceId, runId, additionId } = request.params;
      const { profileId, entryId, afterBlockId, text } = request.body;
      const root = workspaceRoot(workspaceId);
      const storeId = (await service.readWorkspace(root)).id;
      const ledger = await ledgers.store.newestForProfile(storeId, profileId);
      const entry = ledger?.entries.find((candidate) => candidate.id === entryId);
      if (entry === undefined)
        return reply.code(404).send(apiError("not_found", "No such accomplishment."));
      if (!ledgerEntryUsableInCv(entry))
        return reply
          .code(409)
          .send(
            apiError("entry_not_usable", "This accomplishment is marked wrong or kept out of CVs."),
          );
      await service.recordReviewDecision({
        root,
        runId,
        kind: "addition",
        targetId: additionId,
        afterBlockId,
        text,
        evidence: ledgerEntryEvidence(entry, {
          entries: ledger?.entries ?? [],
          facts: await profileFacts(root, ledger?.profile),
        }),
        source: { profileId, entryId },
      });
      const after = await review(workspaceId, runId);
      if (after === undefined) throw new Error("The run's review could not be read.");
      return runReviewView(after);
    },
  );

  app.delete(
    reviewAdditionPath,
    {
      schema: {
        summary: "Take back a line added to the run's current draft",
        description:
          "Removes a line the owner added in this review. 404 when the draft under review has no such added line; 409 review_closed when the run is not awaiting approval. Only people may call it.",
        params,
        response: responses,
      },
    },
    async (request, reply) => {
      const { workspaceId, runId, additionId } = request.params;
      const current = await review(workspaceId, runId);
      const afterBlockId = current?.draft?.sections
        .flatMap((section) => section.blocks)
        .find((block) => block.added?.additionId === additionId)?.added?.afterBlockId;
      if (afterBlockId === undefined)
        return reply.code(404).send(apiError("not_found", "No such added line."));
      await service.recordReviewDecision({
        root: workspaceRoot(workspaceId),
        runId,
        kind: "addition",
        targetId: additionId,
        afterBlockId,
        text: "",
        evidence: [],
      });
      const after = await review(workspaceId, runId);
      if (after === undefined) throw new Error("The run's review could not be read.");
      return runReviewView(after);
    },
  );
}
