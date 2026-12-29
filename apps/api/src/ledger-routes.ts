import { type ApplicationService, newestReviewedProfile } from "@draft-loop/application";
import {
  AccomplishmentLedgerCorrectionError,
  applyAccomplishmentLedgerCorrections,
} from "@draft-loop/application/accomplishment-ledger-corrections";
import { repeatedLedgerEntryIds } from "@draft-loop/application/ledger-repeated-entries";
import {
  type AccomplishmentLedger,
  accomplishmentLedgerCorrectionsSchema,
  accomplishmentLedgerSchema,
} from "@draft-loop/schemas/accomplishment-ledger";
import {
  type AccomplishmentLedgerStore,
  AccomplishmentLedgerStoreError,
  accomplishmentLedgerIsStale,
} from "@draft-loop/storage/accomplishment-ledgers";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { apiError, apiErrorSchema } from "./errors.js";
import { reviewedProfileLedger } from "./reviewed-profile-ledger.js";

/** The tenant's ledgers (#3522). */
export interface AccomplishmentLedgers {
  readonly store: AccomplishmentLedgerStore;
}

/** The application's ledgers, read when a request needs them: a tenant's exist only inside its request. */
export function ledgersOf(application: {
  readonly accomplishmentLedgers?: AccomplishmentLedgers;
}): AccomplishmentLedgers {
  const ledgers = application.accomplishmentLedgers;
  if (ledgers === undefined) throw new Error("This deployment keeps no accomplishment ledgers.");
  return ledgers;
}

export interface LedgerRoutesOptions {
  readonly service: Pick<
    ApplicationService,
    "listCanonicalCandidateProfileVersions" | "readWorkspace"
  >;
  readonly workspaceRoot: (workspaceId: string) => string;
  readonly ledgers: AccomplishmentLedgers;
  /** The time a correction is stated at; tests pass a fixed clock. */
  readonly now?: () => Date;
}

const identifierSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u, "must be a safe identifier");
const params = z.strictObject({ workspaceId: identifierSchema, profileId: identifierSchema });

const ledgerViewSchema = z
  .strictObject({
    ledger: accomplishmentLedgerSchema
      .optional()
      .describe("The newest stored ledger of the profile; absent until one is built."),
    repeatedEntryIds: z
      .array(z.string())
      .optional()
      .describe(
        "Entries that say the same as a fuller entry of the same job or project, which a run leaves out; absent when there is none. An entry the candidate corrected or marked is never one of them.",
      ),
    stale: z
      .boolean()
      .describe("True when the profile has a newer reviewed version than the ledger's."),
    reviewedVersion: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("The profile's newest reviewed version; absent when none is reviewed."),
  })
  .describe("A career profile's accomplishment ledger.")
  .meta({ id: "AccomplishmentLedgerView" });

/** The ledger as the view carries it, with the entries another one repeats (#4058). */
function shownLedger(
  ledger: AccomplishmentLedger | undefined,
  facts: Parameters<typeof repeatedLedgerEntryIds>[1],
) {
  if (ledger === undefined) return {};
  const repeatedEntryIds = [...repeatedLedgerEntryIds(ledger, facts)];
  return { ledger, ...(repeatedEntryIds.length === 0 ? {} : { repeatedEntryIds }) };
}

const errorResponses = { 400: apiErrorSchema, 404: apiErrorSchema, 422: apiErrorSchema };
const path = "/v1/workspaces/:workspaceId/profiles/:profileId/ledger";

/**
 * The accomplishment ledger through the API (#3522), built from the profile's reviewed facts with
 * no model call: a read brings it up to date, so nobody asks for a build.
 */
export function registerLedgerRoutes(parent: FastifyInstance, options: LedgerRoutesOptions): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  const { service, workspaceRoot, ledgers } = options;
  const now = options.now ?? (() => new Date());
  const upToDate = reviewedProfileLedger({
    service,
    workspaceRoot,
    ledgers: () => ledgers.store,
    now,
  });

  const reviewed = async (workspaceId: string, profileId: string) =>
    newestReviewedProfile(
      await service.listCanonicalCandidateProfileVersions({
        root: workspaceRoot(workspaceId),
        profileId,
      }),
      profileId,
    );
  // The store keys ledgers by the workspace's own id, as the worker and a run read them, not by
  // the name in the path (#3658).
  const storeId = async (workspaceId: string) =>
    (await service.readWorkspace(workspaceRoot(workspaceId))).id;

  app.get(
    path,
    {
      schema: {
        summary: "Read a career profile's accomplishment ledger",
        description:
          "The accomplishments of the profile's newest reviewed version, one per fact that states work, with what an earlier list holds and the candidate's corrections. The read brings the ledger up to date with no model call. 404 when no version is reviewed or it states no work.",
        params,
        response: { 200: ledgerViewSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const { workspaceId, profileId } = request.params;
      const record = await reviewed(workspaceId, profileId);
      const ledger = record === undefined ? undefined : await upToDate(workspaceId, record);
      if (record === undefined || ledger === undefined) {
        return reply.code(404).send(apiError("not_found", "No ledger of this profile."));
      }
      return {
        ...shownLedger(ledger, record.profile.facts),
        stale: accomplishmentLedgerIsStale(ledger, record.profile.version),
        reviewedVersion: record.profile.version,
      };
    },
  );

  app.post(
    `${path}/corrections`,
    {
      schema: {
        summary: "Correct a career profile's accomplishment ledger",
        description:
          "Applies the candidate's corrections to the newest ledger version and saves the next version of the same profile version: a corrected field holds their own words, an entry can be marked wrong or given a usage level. No model call. 409 ledger_changed when baseVersion is no longer the newest; 422 unknown_entry when a correction names no entry.",
        params,
        body: z.strictObject({
          baseVersion: z
            .number()
            .int()
            .positive()
            .describe("The ledger version the corrections were made on."),
          corrections: accomplishmentLedgerCorrectionsSchema,
        }),
        response: { 200: ledgerViewSchema, 409: apiErrorSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const { workspaceId, profileId } = request.params;
      const { baseVersion, corrections } = request.body;
      const record = await reviewed(workspaceId, profileId);
      const id = await storeId(workspaceId);
      const base = await ledgers.store.newestForProfile(id, profileId);
      if (base === undefined) {
        return reply.code(404).send(apiError("not_found", "No ledger of this profile."));
      }
      const changed = () =>
        reply
          .code(409)
          .send(apiError("ledger_changed", "The ledger changed. Reload it and correct again."));
      if (base.version !== baseVersion) return changed();
      let next: typeof base;
      try {
        next = applyAccomplishmentLedgerCorrections(base, corrections, now().toISOString());
      } catch (error) {
        if (error instanceof AccomplishmentLedgerCorrectionError) {
          return reply.code(422).send(apiError(error.code, error.message));
        }
        throw error;
      }
      try {
        await ledgers.store.insert(id, next);
      } catch (error) {
        // Another correction saved this version first.
        if (error instanceof AccomplishmentLedgerStoreError && error.code === "duplicate_ledger") {
          return changed();
        }
        throw error;
      }
      const reviewedVersion = record?.profile.version;
      return {
        ...shownLedger(next, record?.profile.facts),
        stale: reviewedVersion !== undefined && accomplishmentLedgerIsStale(next, reviewedVersion),
        ...(reviewedVersion === undefined ? {} : { reviewedVersion }),
      };
    },
  );
}
