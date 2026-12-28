import { AsyncLocalStorage } from "node:async_hooks";
import {
  CliUserError,
  defaultHostedKnowledgeSourceMaxBytes,
  type RunBudgetCeiling,
} from "@draft-loop/application";
import type { PreferenceSuggestions } from "@draft-loop/application/preference-suggestions";
import { WorkJournalError, type WorkJournalService } from "@draft-loop/application/work-journal";
import type { WorkJournalProfile } from "@draft-loop/application/work-journal-profile";
import type { UrlFetcher } from "@draft-loop/ingestion";
import type { AgentConnectionCapStore } from "@draft-loop/storage/agent-connection-caps";
import type { AgentTokenStore } from "@draft-loop/storage/agent-tokens";
import type { RunSpanStore } from "@draft-loop/storage/run-spans";
import type { WorkspaceActivityStore } from "@draft-loop/storage/workspace-activity";
import type { CreditPurchases, RecordNames, ReviewShareStore } from "@draft-loop/storage-postgres";
import type { FastifyInstance } from "fastify";
import type { ApiOptions } from "./app.js";
import { noBriefExtractions } from "./brief-extraction.js";
import { noCareerCertifications } from "./career-certification-routes.js";
import { noCareerRepositories } from "./career-repository-routes.js";
import { noContentScreening } from "./content-screening-service.js";
import type { TenantEntitlementsFor } from "./entitlement-gate.js";
import { createMemoryIdempotencyStore, type IdempotencyStore } from "./idempotency.js";
import type { KnowledgeOwnersFor } from "./knowledge-access.js";
import { noMaterialReviews } from "./material-reviews.js";
import type { OperatorTenantFor } from "./operator-plan-routes.js";
import { noProfileDerivations } from "./profile-routes.js";
import type { RecordAccessFor } from "./record-access.js";
import type { TenantErasureFor } from "./record-erasure-routes.js";
import type { Caller } from "./request-auth.js";
import { noResearchRuns } from "./research-runs.js";

/** The application the routes serve: one tenant's, or one that dispatches to the caller's. */
export type ApiApplication = NonNullable<ApiOptions["application"]>;

/**
 * One tenant's application: every route's dependencies, bound to that tenant's data. The job page
 * fetcher is not a tenant's but the deployment's, in `TenantApplications`.
 */
export type TenantApplication = Required<
  Omit<
    ApiApplication,
    | "budgetCeiling"
    | "idempotency"
    | "contentScreening"
    | "briefExtractions"
    | "profileDerivations"
    | "jobPageFetcher"
    | "workJournal"
    | "workJournalProfile"
    | "sourceEvidenceKinds"
    | "careerInterview"
    | "applicationMaterialDrafts"
    | "researchBriefs"
    | "researchRuns"
    | "materialReviews"
    | "preferenceSuggestions"
    | "factUsage"
    | "careerRepositories"
    | "careerCertifications"
    | "writingSamples"
    | "factSuggestions"
    | "accomplishmentLedgers"
    | "readableExports"
  >
> &
  Pick<
    ApiApplication,
    | "readableExports"
    | "idempotency"
    | "contentScreening"
    | "briefExtractions"
    | "profileDerivations"
    | "workJournal"
    | "workJournalProfile"
    | "sourceEvidenceKinds"
    | "careerInterview"
    | "applicationMaterialDrafts"
    | "researchBriefs"
    | "researchRuns"
    | "materialReviews"
    | "preferenceSuggestions"
    | "factUsage"
    | "careerRepositories"
    | "careerCertifications"
    | "writingSamples"
    | "factSuggestions"
    | "accomplishmentLedgers"
  >;

/** How the API serves many tenants over shared pools (ADR 0011, D3 and D6). */
export interface TenantApplications {
  /** The most one run may spend, the same for every tenant of the deployment. */
  readonly budgetCeiling: RunBudgetCeiling;
  /** The largest source file a tenant may upload, the same for every tenant; intake's default when unset. */
  readonly maxSourceBytes?: number;
  /** The tenant the owner token acts in; without it an owner request reaches no tenant's data. */
  readonly ownerTenantId?: string;
  /** Composes a tenant's application; called again only after the cache drops it. */
  readonly applicationFor: (tenantId: string) => TenantApplication;
  /** How many tenants' applications stay composed; the least recently used goes first. */
  readonly cacheSize?: number;
  /**
   * Which members may reach which of a tenant's candidate records. Sign-in mode needs it to serve
   * workspaces; it also serves `GET /v1/workspaces` in both modes.
   */
  readonly recordAccessFor?: RecordAccessFor;
  /** Which candidate record owns each of a tenant's knowledge bases; sign-in mode needs it. */
  readonly knowledgeOwnersFor?: KnowledgeOwnersFor;
  /**
   * Erases a tenant's candidate records and the tenant itself; without it neither
   * `DELETE /v1/workspaces/:id` nor the organisation deletions are served.
   */
  readonly erasureFor?: TenantErasureFor;
  /**
   * Reaches any organisation's plan, credit ledger and idempotency keys for the operator's routes;
   * without it those routes are not served.
   */
  readonly operatorFor?: OperatorTenantFor;
  /**
   * Reaches a tenant's plan entitlements and credit ledger, which a run start is checked against.
   * Sign-in mode requires it; owner-token mode never reads it, since its tenant has no
   * organisation to hold a plan or a ledger.
   */
  readonly entitlementsFor?: TenantEntitlementsFor;
  /**
   * How every tenant's approved job pages are fetched, such as through the separate page fetcher;
   * the pinned fetcher in this process when unset.
   */
  readonly jobPageFetcher?: UrlFetcher;
  /** A tenant's agent tokens (#2159); owner mode reads the owner tenant's to admit agents. */
  readonly agentTokensFor?: (tenantId: string) => AgentTokenStore;
  /** A tenant's assistant connection caps (#2656); without it a grant never spends. */
  readonly agentConnectionCapsFor?: (tenantId: string) => AgentConnectionCapStore;
  /** A tenant's stored run spans (#1103); without it the run trace route is not served. */
  readonly runSpansFor?: (tenantId: string) => Pick<RunSpanStore, "list" | "listRun">;
  /** A tenant's workspace activity (#3559); without it the activity feed is not served. */
  readonly workspaceActivityFor?: (tenantId: string) => WorkspaceActivityStore;
  /** A tenant's candidate record names (#2737); without it records are shown by id only. */
  readonly recordNamesFor?: (tenantId: string) => RecordNames;
  /** A tenant's shared reviews; without it no review is shared. */
  readonly reviewSharesFor?: (tenantId: string) => ReviewShareStore;
  /** A tenant's credit pack purchases (#2709); without it payment events grant nothing. */
  readonly creditPurchasesFor?: (tenantId: string) => Pick<CreditPurchases, "record" | "refund">;
}

export const defaultTenantCacheSize = 100;

/** A route ran with no tenant bound to its request: it fails rather than guess one. */
export class TenantContextMissingError extends Error {
  override readonly name = "TenantContextMissingError";
  constructor() {
    super("The request has no tenant.");
  }
}

/** The tenant a caller acts in: a member's organisation, or the owner token's tenant. */
export function tenantIdOf(
  caller: Caller | undefined,
  ownerTenantId: string | undefined,
): string | undefined {
  if (caller === undefined) return undefined;
  return caller.kind === "member" ? caller.tenantId : ownerTenantId;
}

/** Keeps the most recently used values up to `size`, dropping the least recently used. */
function leastRecentlyUsed<Value>(size: number, create: (key: string) => Value) {
  if (!Number.isInteger(size) || size < 1) throw new RangeError("The cache needs a size of 1+.");
  const entries = new Map<string, Value>();
  return (key: string): Value => {
    const existing = entries.get(key);
    if (existing !== undefined) {
      // Map order is insertion order: re-inserting marks the entry as the newest.
      entries.delete(key);
      entries.set(key, existing);
      return existing;
    }
    const created = create(key);
    entries.set(key, created);
    if (entries.size > size) {
      const oldest = entries.keys().next().value;
      if (oldest !== undefined) entries.delete(oldest);
    }
    return created;
  };
}

/**
 * An object whose every read goes to the value `current` returns at that moment, except the
 * `fixed` properties, which routes read once as they are registered, outside any request.
 */
function forwarding<Target extends object>(
  current: () => Target,
  fixed: Partial<Target> = {},
): Target {
  return new Proxy({} as Target, {
    get: (_target, property) => {
      if (Object.hasOwn(fixed, property)) return Reflect.get(fixed, property);
      const target = current();
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
    has: (_target, property) => Reflect.has(current(), property),
  });
}

/** Scopes a shared store's keys by tenant, so one tenant's key never replays another's result. */
function tenantIdempotency(shared: IdempotencyStore, tenantId: string): IdempotencyStore {
  return {
    once: (scope, key, request, produce) =>
      shared.once(`${tenantId}\u0000${scope}`, key, request, produce),
  };
}

const noWorkJournalProfile: WorkJournalProfile = {
  repositoriesRead: async () => [],
  add: async () => ({ status: "no-profile" }),
};

const unavailable = async (): Promise<never> => {
  throw new WorkJournalError("approval_unavailable", "This server keeps no work journal.");
};

/** Stands in for a tenant composed without a work journal. */
const unavailableWorkJournal: WorkJournalService = {
  record: unavailable,
  recordProject: unavailable,
  list: unavailable,
  listFull: unavailable,
  get: unavailable,
  review: unavailable,
  intake: unavailable,
  setIntake: unavailable,
  setAcceptsWithoutPullRequest: unavailable,
};

/**
 * Serves each request from its caller's tenant. A `preHandler` hook, which runs after sign-in and
 * body parsing, binds the caller's tenant application to the request's async context; the
 * returned application forwards every call to it. A route that runs with no tenant bound throws,
 * so no request ever falls back to another tenant's data.
 */
export function registerTenantApplications(
  app: FastifyInstance,
  tenants: TenantApplications,
): ApiApplication {
  const context = new AsyncLocalStorage<TenantApplication & { idempotency: IdempotencyStore }>();
  // Only for applications without a store of their own, such as in tests without Postgres.
  const sharedIdempotency = createMemoryIdempotencyStore();
  const applicationFor = leastRecentlyUsed(
    tenants.cacheSize ?? defaultTenantCacheSize,
    (tenantId) => {
      const application = tenants.applicationFor(tenantId);
      return {
        ...application,
        idempotency: application.idempotency ?? tenantIdempotency(sharedIdempotency, tenantId),
      };
    },
  );

  app.addHook("preHandler", (request, reply, done) => {
    const tenantId = tenantIdOf(request.caller, tenants.ownerTenantId);
    if (tenantId === undefined) {
      done();
      return;
    }
    // Content-free: the tenant and member ids, never an email or token.
    const log = request.log.child({
      tenantId,
      ...(request.caller?.kind === "member" ? { memberId: request.caller.memberId } : {}),
    });
    request.log = log;
    reply.log = log;
    context.run(applicationFor(tenantId), done);
  });

  const current = () => {
    const application = context.getStore();
    if (application === undefined) throw new TenantContextMissingError();
    return application;
  };
  return {
    service: forwarding(() => current().service),
    workspaceRoot: (workspaceId) => current().workspaceRoot(workspaceId),
    idempotency: {
      once: async (scope, key, request, produce) =>
        current().idempotency.once(scope, key, request, produce),
    },
    enqueueRun: async (workspaceId, runId) => current().enqueueRun(workspaceId, runId),
    budgetCeiling: tenants.budgetCeiling,
    monthUsage: async (month) => current().monthUsage(month),
    knowledgeIntake: forwarding(() => current().knowledgeIntake, {
      maxSourceBytes: tenants.maxSourceBytes ?? defaultHostedKnowledgeSourceMaxBytes,
    }),
    knowledgeStore: forwarding(() => current().knowledgeStore),
    sensitivityRules: forwarding(() => current().sensitivityRules),
    consents: forwarding(() => current().consents),
    recordArchives: forwarding(() => current().recordArchives),
    readableExports: forwarding(() => {
      const exports = current().readableExports;
      if (exports === undefined) throw new TenantContextMissingError();
      return exports;
    }),
    // An application composed without screening holds none, so nothing is quarantined.
    contentScreening: forwarding(() => current().contentScreening ?? noContentScreening),
    // An application composed without a queue extracts nothing on the worker.
    briefExtractions: forwarding(() => current().briefExtractions ?? noBriefExtractions),
    // Nor does it derive career profiles there.
    profileDerivations: forwarding(() => current().profileDerivations ?? noProfileDerivations),
    // Nor does it review saved cover letters there.
    materialReviews: forwarding(() => current().materialReviews ?? noMaterialReviews),
    // Nor does it research applications there.
    researchRuns: forwarding(() => current().researchRuns ?? noResearchRuns),
    // An application composed without a journal refuses every note as unavailable.
    workJournal: forwarding(() => current().workJournal ?? unavailableWorkJournal),
    // An application composed without a profile to add to leaves an approved note as evidence.
    workJournalProfile: forwarding(() => current().workJournalProfile ?? noWorkJournalProfile),
    sourceEvidenceKinds: forwarding(() => {
      const kinds = current().sourceEvidenceKinds;
      if (kinds === undefined) throw new TenantContextMissingError();
      return kinds;
    }),
    applicationMaterialDrafts: forwarding(() => {
      const drafts = current().applicationMaterialDrafts;
      if (drafts === undefined) throw new TenantContextMissingError();
      return drafts;
    }),
    researchBriefs: forwarding(() => {
      const briefs = current().researchBriefs;
      if (briefs === undefined) throw new TenantContextMissingError();
      return briefs;
    }),
    // Read per request: the tenant's sessions, and the deployment's Claude route and ceiling.
    careerInterview: {
      sessions: forwarding(() => {
        const interview = current().careerInterview;
        if (interview === undefined) throw new TenantContextMissingError();
        return interview.sessions;
      }),
      get route() {
        return current().careerInterview?.route;
      },
      get allowProviderData() {
        return current().careerInterview?.allowProviderData ?? false;
      },
    },
    // An application composed without suggestions has none waiting and refuses every decision.
    preferenceSuggestions: forwarding(
      () => current().preferenceSuggestions ?? noPreferenceSuggestions,
    ),
    writingSamples: forwarding(() => {
      const samples = current().writingSamples;
      if (samples === undefined) throw new TenantContextMissingError();
      return samples;
    }),
    factUsage: forwarding(() => {
      const factUsage = current().factUsage;
      if (factUsage === undefined) throw new TenantContextMissingError();
      return factUsage;
    }),
    careerCertifications: forwarding(
      () => current().careerCertifications ?? noCareerCertifications,
    ),
    careerRepositories: forwarding(() => current().careerRepositories ?? noCareerRepositories),
    factSuggestions: forwarding(() => {
      const suggestions = current().factSuggestions;
      if (suggestions === undefined) throw new TenantContextMissingError();
      return suggestions;
    }),
    accomplishmentLedgers: forwarding(() => {
      const ledgers = current().accomplishmentLedgers;
      if (ledgers === undefined) throw new TenantContextMissingError();
      return ledgers;
    }),
    ...(tenants.jobPageFetcher === undefined ? {} : { jobPageFetcher: tenants.jobPageFetcher }),
  };
}

const noPreferenceSuggestions: PreferenceSuggestions = {
  list: async () => [],
  accept: async () => {
    throw new CliUserError("No preference suggestion is waiting for a decision.");
  },
  dismiss: async () => {
    throw new CliUserError("No preference suggestion is waiting for a decision.");
  },
  sources: async () => [],
};
