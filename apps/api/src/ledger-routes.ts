import { type ApplicationService, newestReviewedProfile } from "@draft-loop/application";
import {
  AccomplishmentLedgerCorrectionError,
  applyAccomplishmentLedgerCorrections,
} from "@draft-loop/application/accomplishment-ledger-corrections";
import { repeatedLedgerEntryIds } from "@draft-loop/application/ledger-repeated-entries";
import type { LedgerBuildState } from "@draft-loop/run-queue";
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

/** One reviewed profile version of one workspace, as the API addresses a ledger build. */
export interface LedgerBuildAddress {
  readonly workspaceId: string;
  readonly profileId: string;
  readonly profileVersion: number;
  /** Extend the version's existing ledger: only follow-up calls, entries kept (#3710). */
  readonly extend?: boolean;
}

/** The tenant's ledgers and the worker's builds of them (#3522). */
export interface AccomplishmentLedgers {
  readonly store: AccomplishmentLedgerStore;
  /** Queues a build; false when one for the same profile version already waits or runs. */
  readonly queue: (address: LedgerBuildAddress) => Promise<boolean>;
  /** Where the version's newest build stands; undefined when none was queued. */
  readonly state: (address: LedgerBuildAddress) => Promise<LedgerBuildState | undefined>;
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

const buildSchema = z
  .union([
    z.strictObject({ status: z.literal("pending") }),
    z.strictObject({ status: z.literal("done"), outcome: z.string() }),
    z.strictObject({ status: z.literal("failed") }),
  ])
  .describe(
    "Where the build of the newest reviewed version stands. done carries the worker's outcome word: built, kept, superseded, not-reviewed, paused, consent-required, record-erased or unavailable.",
  );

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
    build: buildSchema.optional(),
  })
  .describe("A career profile's accomplishment ledger and where its build stands.")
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

const buildBody = z
  .strictObject({
    extend: z
      .boolean()
      .optional()
      .describe(
        "true asks again for accomplishments a version's existing ledger misses; its entries stay.",
      ),
  })
  .nullish();

const errorResponses = { 400: apiErrorSchema, 404: apiErrorSchema, 422: apiErrorSchema };
const path = "/v1/workspaces/:workspaceId/profiles/:profileId/ledger";

/**
 * The accomplishment ledger through the API (#3522): a build of the profile's newest reviewed
 * version queued on the worker, and the stored ledger with whether it is stale. The model call
 * gate counts a build request against the plan's model calls per day, and the model call switch
 * refuses it while paused, before this handler runs.
 */
export function registerLedgerRoutes(parent: FastifyInstance, options: LedgerRoutesOptions): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  const { service, workspaceRoot, ledgers } = options;
  const now = options.now ?? (() => new Date());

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

  app.post(
    path,
    {
      schema: {
        summary: "Build the accomplishment ledger of a career profile",
        description:
          "Queues a build of the profile's newest reviewed version for a worker: one model call per profile subject, from the cited evidence with withheld sections left out. A version that already has its ledger answers 200 with it and queues nothing, unless extend is true: then a build is queued that keeps the ledger's entries, asks the subjects with no entry and, while the ledger is under half full, the subjects with three entries or more for what they miss, and stores what it finds as a version that corrects it. Counts as one model call outside a run. 409 profile_not_reviewed when no version is reviewed.",
        params,
        body: buildBody,
        response: {
          200: ledgerViewSchema,
          202: ledgerViewSchema,
          409: apiErrorSchema,
          ...errorResponses,
        },
      },
    },
    async (request, reply) => {
      const { workspaceId, profileId } = request.params;
      const record = await reviewed(workspaceId, profileId);
      if (record === undefined) {
        return reply
          .code(409)
          .send(apiError("profile_not_reviewed", "Review this career profile first."));
      }
      const profileVersion = record.profile.version;
      const id = await storeId(workspaceId);
      const existing = await ledgers.store.forProfileVersion(id, profileId, profileVersion);
      const extend = request.body?.extend === true;
      if (existing !== undefined && !extend) {
        return reply.code(200).send({
          ...shownLedger(existing, record.profile.facts),
          stale: false,
          reviewedVersion: profileVersion,
        });
      }
      if (existing !== undefined) {
        await ledgers.queue({ workspaceId, profileId, profileVersion, extend: true });
        return reply.code(202).send({
          ...shownLedger(existing, record.profile.facts),
          stale: false,
          reviewedVersion: profileVersion,
          build: { status: "pending" as const },
        });
      }
      await ledgers.queue({ workspaceId, profileId, profileVersion });
      const previous = await ledgers.store.newestForProfile(id, profileId);
      return reply.code(202).send({
        ...shownLedger(previous, record.profile.facts),
        stale: previous !== undefined,
        reviewedVersion: profileVersion,
        build: { status: "pending" as const },
      });
    },
  );

  app.get(
    path,
    {
      schema: {
        summary: "Read a career profile's accomplishment ledger",
        description:
          "The newest stored ledger, whether the profile was reviewed again since, and where the build of its newest reviewed version stands. 404 when there is neither a ledger nor a build.",
        params,
        response: { 200: ledgerViewSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const { workspaceId, profileId } = request.params;
      // The profile first: an unknown workspace answers 404 before the store is read.
      const record = await reviewed(workspaceId, profileId);
      const ledger = await ledgers.store.newestForProfile(await storeId(workspaceId), profileId);
      const reviewedVersion = record?.profile.version;
      const build =
        reviewedVersion === undefined
          ? undefined
          : await ledgers.state({ workspaceId, profileId, profileVersion: reviewedVersion });
      if (ledger === undefined && build === undefined) {
        return reply.code(404).send(apiError("not_found", "No ledger of this profile."));
      }
      return {
        ...shownLedger(ledger, record?.profile.facts),
        stale:
          ledger !== undefined &&
          reviewedVersion !== undefined &&
          accomplishmentLedgerIsStale(ledger, reviewedVersion),
        ...(reviewedVersion === undefined ? {} : { reviewedVersion }),
        ...(build === undefined ? {} : { build }),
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
