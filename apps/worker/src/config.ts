import {
  type DeploymentAuthMode,
  DeploymentAuthModeConfigError,
  type RunBudgetCeiling,
  readDeploymentAuthMode,
  readRunBudgetCeiling,
} from "@draft-loop/application";
import {
  FeaturePreviewsConfigError,
  type FeatureReach,
  readFeatureReach,
} from "@draft-loop/application/feature-previews";
import { parseRuntimeRoleMembers, readPoolSize } from "@draft-loop/storage-postgres";

import { type BlobBackendConfig, readBlobBackend } from "./blob-backend.js";
import {
  type ClaudeRefusalFallbackConfig,
  readClaudeRefusalFallback,
} from "./claude-refusal-fallback.js";
import { WorkerConfigError } from "./config-error.js";
import { type CriticFallbackConfig, readCriticFallback } from "./critic-fallback-config.js";
import { readLocalModelEndpoint } from "./local-models-config.js";
import { readModelRoutes, type WorkerModelRoutes } from "./route-config.js";

export { WorkerConfigError } from "./config-error.js";

export interface WorkerConfig {
  /** The runtime role's connection: no superuser and no `BYPASSRLS`, so row-level security holds. */
  readonly databaseUrl: string;
  readonly databaseSchema: string;
  readonly queueSchema: string;
  /** Where the tenants' files live: Cloud Storage, or a directory on a self-hosted stack. */
  readonly blobs: BlobBackendConfig;
  /** Whether runs may send approved material to providers; off unless the deployment says so. */
  readonly allowProviderData: boolean;
  /**
   * Whether each job needs its candidate record's current provider transmission consent;
   * `allowProviderData` stays a ceiling above it. Always on when `DRAFT_LOOP_AUTH_MODE` is `oidc`;
   * in owner mode, off unless `DRAFT_LOOP_REQUIRE_CONSENT` says so.
   */
  readonly requireConsent: boolean;
  /**
   * Whether a missing screening result counts against a job's material (#1677). The same
   * `DRAFT_LOOP_SCREENING` the API reads: on unless it is `off`, so a job whose brief or knowledge
   * source has no stored result is held, never run as clear. The mode only decides this; the
   * worker screens nothing.
   */
  readonly requireScreening: boolean;
  /** The deployment's limit per run, re-checked before each run executes. */
  readonly budgetCeiling: RunBudgetCeiling;
  /**
   * The model routes, `vertex` or the self-hosted `direct`; absent on the dev stack, where runs
   * use fixtures and call no provider.
   */
  readonly modelRoutes?: WorkerModelRoutes;
  /** The separate page fetcher public repositories are read through; the worker itself when unset. */
  readonly pageFetcherUrl?: string;
  /** Whose queued repository reads are taken (#4201); nobody's when unset. */
  readonly repositoryFacts?: FeatureReach;
  /** Whether those repositories are checked daily for new work (#4213); off by default. */
  readonly repositoryWatch?: { readonly ownerTenantId?: string };
  /** The deployment's endpoint for `local` models; without it a local model's call is refused. */
  readonly localModelEndpoint?: string;
  /** The critic a run switches to after a provider error it cannot wait out (#3131). */
  readonly criticFallback?: CriticFallbackConfig;
  /** The model a refused Claude call retries on once, on a direct Claude route (#3275). */
  readonly claudeRefusalFallback?: ClaudeRefusalFallbackConfig;
  /** Touched once the worker is claiming jobs, for a container health check. */
  readonly readyFile?: string;
  /**
   * `serve` keeps claiming until it is stopped (the local stack); `drain` stops once the queue has
   * had no job for `idleMs`, for a worker that runs as a Cloud Run job.
   */
  readonly mode: { readonly kind: "serve" } | { readonly kind: "drain"; readonly idleMs: number };
  /** Connections this process may hold for storage and for the queue (`DRAFT_LOOP_*_POOL_SIZE`). */
  readonly databasePoolSize: number;
  readonly queuePoolSize: number;
}

export interface MigrationConfig {
  /** The schema owner's connection, used only by the migration job. */
  readonly databaseUrl: string;
  readonly databaseSchema: string;
  readonly queueSchema: string;
  /** The role the API and the worker connect as, granted table access only. */
  readonly runtimeRole: string;
  /** The IAM database users made members of the runtime role on Cloud SQL; none locally. */
  readonly runtimeMembers: readonly string[];
}

const schemaPattern = /^[a-z_][a-z0-9_]{0,62}$/u;

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name] ?? "";
  if (value === "") throw new WorkerConfigError(`${name} is required.`);
  return value;
}

function schemaName(env: NodeJS.ProcessEnv, name: string, fallback: string): string {
  const value = env[name] ?? fallback;
  if (!schemaPattern.test(value)) throw new WorkerConfigError(`${name} must be a schema name.`);
  return value;
}

function flag(env: NodeJS.ProcessEnv, name: string): boolean {
  const value = env[name] ?? "false";
  if (value !== "true" && value !== "false") {
    throw new WorkerConfigError(`${name} must be true or false.`);
  }
  return value === "true";
}

function authMode(env: NodeJS.ProcessEnv): DeploymentAuthMode {
  try {
    return readDeploymentAuthMode(env);
  } catch (error) {
    if (error instanceof DeploymentAuthModeConfigError) throw new WorkerConfigError(error.message);
    throw error;
  }
}

/**
 * A sign-in deployment always checks consent, so a worker setting cannot switch the check off: an
 * explicit `false` beside `oidc` is refused at startup rather than ignored. In owner mode the
 * setting keeps its meaning, off by default, because the local stack's one worker also serves its
 * owner-mode API, whose runs carry no consent.
 */
function consentRequired(env: NodeJS.ProcessEnv): boolean {
  const name = "DRAFT_LOOP_REQUIRE_CONSENT";
  const explicit = env[name] === undefined ? undefined : flag(env, name);
  if (authMode(env) !== "oidc") return explicit ?? false;
  if (explicit === false) {
    throw new WorkerConfigError(
      `${name}=false is not allowed when DRAFT_LOOP_AUTH_MODE is oidc; remove it, as a sign-in deployment always checks consent.`,
    );
  }
  return true;
}

const screeningModes = ["off", "rules", "rules+model"];

/** Screening is on unless `DRAFT_LOOP_SCREENING` is `off`; an unknown value is a startup error. */
function screeningRequired(env: NodeJS.ProcessEnv): boolean {
  const value = env.DRAFT_LOOP_SCREENING ?? "";
  if (value !== "" && !screeningModes.includes(value)) {
    throw new WorkerConfigError(
      `DRAFT_LOOP_SCREENING must be one of ${screeningModes.join(", ")}.`,
    );
  }
  return value !== "off";
}

function optional(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name] ?? "";
  return value === "" ? undefined : value;
}

/**
 * Reads the worker's settings. Connection strings come from the deployment's secrets and bucket
 * names from its infrastructure, never from this repository. The worker serves every tenant, each
 * job naming its own. `DRAFT_LOOP_TENANT_ID` only tells the daily repository check
 * which tenant an owner deployment has, since such a deployment records no activity.
 */
export function readWorkerConfig(env: NodeJS.ProcessEnv): WorkerConfig {
  const allow = flag(env, "DRAFT_LOOP_ALLOW_PROVIDER_DATA");
  const requireConsent = consentRequired(env);
  const readyFile = optional(env, "DRAFT_LOOP_WORKER_READY_FILE");
  const modelRoutes = readModelRoutes(env);
  const localModelEndpoint = readLocalModelEndpoint(env);
  const criticFallback = readCriticFallback(env);
  const claudeRefusalFallback = readClaudeRefusalFallback(env, modelRoutes);
  return {
    databaseUrl: required(env, "DRAFT_LOOP_DATABASE_URL"),
    databaseSchema: schemaName(env, "DRAFT_LOOP_DATABASE_SCHEMA", "draft_loop"),
    queueSchema: schemaName(env, "DRAFT_LOOP_QUEUE_SCHEMA", "draft_loop_queue"),
    blobs: readBlobBackend(env),
    allowProviderData: allow,
    requireConsent,
    requireScreening: screeningRequired(env),
    budgetCeiling: readRunBudgetCeiling(env),
    ...(modelRoutes === undefined ? {} : { modelRoutes }),
    ...(localModelEndpoint === undefined ? {} : { localModelEndpoint }),
    ...(criticFallback === undefined ? {} : { criticFallback }),
    ...(claudeRefusalFallback === undefined ? {} : { claudeRefusalFallback }),
    ...repositoryFactSettings(env),
    ...(readyFile === undefined ? {} : { readyFile }),
    mode: workerMode(env),
    ...workerPoolSizes(env),
  };
}

/** Whom repository facts reach, refused with the worker's own error. */
function repositoryReach(env: NodeJS.ProcessEnv, on: boolean): FeatureReach {
  try {
    return readFeatureReach(env, "repository-facts", on);
  } catch (error) {
    if (error instanceof FeaturePreviewsConfigError) throw new WorkerConfigError(error.message);
    throw error;
  }
}

/** `DRAFT_LOOP_REPOSITORY_FACTS` and the page fetcher repositories are read through (#4201). */
function repositoryFactSettings(
  env: NodeJS.ProcessEnv,
): Pick<WorkerConfig, "repositoryFacts" | "repositoryWatch" | "pageFetcherUrl"> {
  const value = env.DRAFT_LOOP_REPOSITORY_FACTS ?? "";
  if (!["", "on", "off"].includes(value)) {
    throw new WorkerConfigError("DRAFT_LOOP_REPOSITORY_FACTS must be on or off.");
  }
  const watch = env.DRAFT_LOOP_REPOSITORY_WATCH ?? "";
  if (!["", "on", "off"].includes(watch)) {
    throw new WorkerConfigError("DRAFT_LOOP_REPOSITORY_WATCH must be on or off.");
  }
  const reach = repositoryReach(env, value === "on");
  if (reach.kind === "off") return {};
  const ownerTenantId = env.DRAFT_LOOP_TENANT_ID ?? "";
  const pageFetcherUrl = env.DRAFT_LOOP_PAGE_FETCHER_URL ?? "";
  if (pageFetcherUrl !== "" && !/^https?:\/\/[^/?#@\s]+\/?$/u.test(pageFetcherUrl)) {
    throw new WorkerConfigError(
      "DRAFT_LOOP_PAGE_FETCHER_URL must be an http or https origin, with no path, query or credentials.",
    );
  }
  return {
    repositoryFacts: reach,
    ...(watch === "on" ? { repositoryWatch: ownerTenantId === "" ? {} : { ownerTenantId } } : {}),
    ...(pageFetcherUrl === "" ? {} : { pageFetcherUrl }),
  };
}

/**
 * The worker runs one job at a time, so 4 storage and 2 queue connections suffice, and two
 * executions overlapping during a deploy still fit staging's 25 next to the API and Keycloak.
 */
function workerPoolSizes(
  env: NodeJS.ProcessEnv,
): Pick<WorkerConfig, "databasePoolSize" | "queuePoolSize"> {
  try {
    return {
      databasePoolSize: readPoolSize(env, "DRAFT_LOOP_DATABASE_POOL_SIZE", 4),
      queuePoolSize: readPoolSize(env, "DRAFT_LOOP_QUEUE_POOL_SIZE", 2),
    };
  } catch (error) {
    throw new WorkerConfigError((error as Error).message);
  }
}

const idleMsRange = { min: 1_000, max: 3_600_000, fallback: 60_000 };

function workerMode(env: NodeJS.ProcessEnv): WorkerConfig["mode"] {
  const kind = env.DRAFT_LOOP_WORKER_MODE ?? "serve";
  if (kind === "serve") return { kind };
  if (kind !== "drain")
    throw new WorkerConfigError("DRAFT_LOOP_WORKER_MODE must be serve or drain.");
  const raw = env.DRAFT_LOOP_WORKER_IDLE_MS ?? "";
  const idleMs = raw === "" ? idleMsRange.fallback : Number(raw);
  if (!Number.isInteger(idleMs) || idleMs < idleMsRange.min || idleMs > idleMsRange.max) {
    throw new WorkerConfigError(
      "DRAFT_LOOP_WORKER_IDLE_MS must be a whole number of milliseconds from 1000 to 3600000.",
    );
  }
  return { kind, idleMs };
}

function runtimeMembers(env: NodeJS.ProcessEnv): readonly string[] {
  try {
    return parseRuntimeRoleMembers(env.DRAFT_LOOP_RUNTIME_MEMBERS);
  } catch {
    throw new WorkerConfigError(
      "DRAFT_LOOP_RUNTIME_MEMBERS must list IAM database users, name@project.iam, separated by commas.",
    );
  }
}

/** Reads the migration job's settings: the owner's connection and the runtime role to grant. */
export function readMigrationConfig(env: NodeJS.ProcessEnv): MigrationConfig {
  const runtimeRole = required(env, "DRAFT_LOOP_RUNTIME_ROLE");
  if (!schemaPattern.test(runtimeRole)) {
    throw new WorkerConfigError("DRAFT_LOOP_RUNTIME_ROLE must be a role name.");
  }
  return {
    databaseUrl: required(env, "DRAFT_LOOP_MIGRATION_DATABASE_URL"),
    databaseSchema: schemaName(env, "DRAFT_LOOP_DATABASE_SCHEMA", "draft_loop"),
    queueSchema: schemaName(env, "DRAFT_LOOP_QUEUE_SCHEMA", "draft_loop_queue"),
    runtimeRole,
    runtimeMembers: runtimeMembers(env),
  };
}
