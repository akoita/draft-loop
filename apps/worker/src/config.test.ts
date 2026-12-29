import { RunBudgetCeilingConfigError } from "@draft-loop/application";
import { describe, expect, it } from "vitest";
import { readMigrationConfig, readWorkerConfig, WorkerConfigError } from "./config.js";

const env = {
  DRAFT_LOOP_DATABASE_URL: "postgres://runtime@db.example.test/draft_loop",
  DRAFT_LOOP_BLOB_BUCKET: "draft-loop-local",
  DRAFT_LOOP_RUN_MAX_ROUNDS: "5",
  DRAFT_LOOP_RUN_MAX_COST_USD: "3",
  DRAFT_LOOP_RUN_MAX_DURATION_MS: "1800000",
};

describe("readWorkerConfig", () => {
  it("reads the database, bucket and run ceiling, with provider data off by default", () => {
    expect(readWorkerConfig(env)).toEqual({
      databaseUrl: env.DRAFT_LOOP_DATABASE_URL,
      databaseSchema: "draft_loop",
      queueSchema: "draft_loop_queue",
      blobs: { kind: "gcs", bucket: "draft-loop-local" },
      allowProviderData: false,
      requireConsent: false,
      requireScreening: true,
      budgetCeiling: { maxRounds: 5, maxCostUsd: 3, maxDurationMs: 1_800_000 },
      mode: { kind: "serve" },
      databasePoolSize: 4,
      queuePoolSize: 2,
    });
    expect(
      readWorkerConfig({ ...env, DRAFT_LOOP_ALLOW_PROVIDER_DATA: "true" }).allowProviderData,
    ).toBe(true);
    expect(readWorkerConfig({ ...env, DRAFT_LOOP_REQUIRE_CONSENT: "true" }).requireConsent).toBe(
      true,
    );
  });

  it("always checks consent in sign-in mode, and refuses to have it switched off", () => {
    const oidc = { ...env, DRAFT_LOOP_AUTH_MODE: "oidc" };
    expect(readWorkerConfig(oidc).requireConsent).toBe(true);
    expect(readWorkerConfig({ ...oidc, DRAFT_LOOP_REQUIRE_CONSENT: "true" }).requireConsent).toBe(
      true,
    );
    expect(() => readWorkerConfig({ ...oidc, DRAFT_LOOP_REQUIRE_CONSENT: "false" })).toThrow(
      WorkerConfigError,
    );
    expect(() => readWorkerConfig({ ...oidc, DRAFT_LOOP_REQUIRE_CONSENT: "1" })).toThrow(
      WorkerConfigError,
    );
  });

  it("keeps the consent setting's default and meaning in owner mode", () => {
    for (const mode of ["", "owner"]) {
      const owner = { ...env, DRAFT_LOOP_AUTH_MODE: mode };
      expect(readWorkerConfig(owner).requireConsent).toBe(false);
      expect(
        readWorkerConfig({ ...owner, DRAFT_LOOP_REQUIRE_CONSENT: "false" }).requireConsent,
      ).toBe(false);
      expect(
        readWorkerConfig({ ...owner, DRAFT_LOOP_REQUIRE_CONSENT: "true" }).requireConsent,
      ).toBe(true);
    }
  });

  it("holds material with no screening result unless screening is off, and refuses an unknown mode", () => {
    for (const mode of ["", "rules", "rules+model"]) {
      expect(readWorkerConfig({ ...env, DRAFT_LOOP_SCREENING: mode }).requireScreening).toBe(true);
    }
    expect(readWorkerConfig({ ...env, DRAFT_LOOP_SCREENING: "off" }).requireScreening).toBe(false);
    expect(() => readWorkerConfig({ ...env, DRAFT_LOOP_SCREENING: "none" })).toThrow(
      WorkerConfigError,
    );
  });

  it("serves every tenant, so a tenant id in the shared environment changes nothing", () => {
    expect(readWorkerConfig({ ...env, DRAFT_LOOP_TENANT_ID: "owner" })).toEqual(
      readWorkerConfig(env),
    );
    expect(readWorkerConfig({ ...env, DRAFT_LOOP_TENANT_ID: "a/b" })).not.toHaveProperty(
      "tenantId",
    );
  });

  it.each([
    ["without a database", { DRAFT_LOOP_DATABASE_URL: "" }],
    ["with an unclear provider-data setting", { DRAFT_LOOP_ALLOW_PROVIDER_DATA: "yes" }],
    ["with an unclear consent setting", { DRAFT_LOOP_REQUIRE_CONSENT: "1" }],
    ["with an unknown mode", { DRAFT_LOOP_WORKER_MODE: "batch" }],
    ["with an unknown sign-in mode", { DRAFT_LOOP_AUTH_MODE: "password" }],
    [
      "with too short an idle time",
      { DRAFT_LOOP_WORKER_MODE: "drain", DRAFT_LOOP_WORKER_IDLE_MS: "10" },
    ],
    [
      "with a fractional idle time",
      { DRAFT_LOOP_WORKER_MODE: "drain", DRAFT_LOOP_WORKER_IDLE_MS: "1500.5" },
    ],
  ])("refuses settings %s", (_label, override) => {
    expect(() => readWorkerConfig({ ...env, ...override })).toThrow(WorkerConfigError);
  });

  it("reads the model gateway when a Vertex project is set", () => {
    const gateway = readWorkerConfig({
      ...env,
      DRAFT_LOOP_VERTEX_PROJECT_ID: "synthetic-project",
      DRAFT_LOOP_VERTEX_PRICE_FACTOR: "1.1",
      DRAFT_LOOP_OPENAI_KEY_SECRET: "projects/synthetic/secrets/openai-key/versions/latest",
    }).modelRoutes;

    expect(readWorkerConfig(env).modelRoutes).toBeUndefined();
    expect(gateway).toMatchObject({
      kind: "vertex",
      gateway: { vertexProjectId: "synthetic-project", vertexLocation: "eu" },
    });
  });

  it("reads drain mode with its idle time, a minute by default", () => {
    expect(readWorkerConfig({ ...env, DRAFT_LOOP_WORKER_MODE: "drain" }).mode).toEqual({
      kind: "drain",
      idleMs: 60_000,
    });
    expect(
      readWorkerConfig({
        ...env,
        DRAFT_LOOP_WORKER_MODE: "drain",
        DRAFT_LOOP_WORKER_IDLE_MS: "5000",
      }).mode,
    ).toEqual({ kind: "drain", idleMs: 5_000 });
  });

  it("reads the fallback critic as company:model, and refuses any other shape (#3131)", () => {
    expect(readWorkerConfig(env).criticFallback).toBeUndefined();
    expect(
      readWorkerConfig({ ...env, DRAFT_LOOP_CRITIC_FALLBACK: "anthropic:claude-haiku-5-5" })
        .criticFallback,
    ).toEqual({ company: "anthropic", modelId: "claude-haiku-5-5" });
    for (const value of ["anthropic", ":model", "Anthropic:x", "anthropic:x y"])
      expect(() => readWorkerConfig({ ...env, DRAFT_LOOP_CRITIC_FALLBACK: value })).toThrow(
        WorkerConfigError,
      );
  });

  it("refuses to start without a run ceiling", () => {
    expect(() => readWorkerConfig({ ...env, DRAFT_LOOP_RUN_MAX_COST_USD: "" })).toThrow(
      RunBudgetCeilingConfigError,
    );
  });
});

describe("readMigrationConfig", () => {
  it("reads the owner's connection and the runtime role", () => {
    expect(
      readMigrationConfig({
        DRAFT_LOOP_MIGRATION_DATABASE_URL: "postgres://owner@db.example.test/draft_loop",
        DRAFT_LOOP_RUNTIME_ROLE: "draft_loop_app",
      }),
    ).toEqual({
      databaseUrl: "postgres://owner@db.example.test/draft_loop",
      databaseSchema: "draft_loop",
      queueSchema: "draft_loop_queue",
      runtimeRole: "draft_loop_app",
      runtimeMembers: [],
    });
    expect(() =>
      readMigrationConfig({
        DRAFT_LOOP_MIGRATION_DATABASE_URL: "postgres://owner@db.example.test/draft_loop",
        DRAFT_LOOP_RUNTIME_ROLE: "app; drop",
      }),
    ).toThrow(WorkerConfigError);
  });

  it("reads the IAM database users that join the runtime role, and refuses anything else", () => {
    const base = {
      DRAFT_LOOP_MIGRATION_DATABASE_URL: "postgres://owner@db.example.test/draft_loop",
      DRAFT_LOOP_RUNTIME_ROLE: "draft_loop_app",
    };
    expect(
      readMigrationConfig({
        ...base,
        DRAFT_LOOP_RUNTIME_MEMBERS:
          " api-runtime@example-proj.iam, worker-runtime@example-proj.iam ",
      }).runtimeMembers,
    ).toEqual(["api-runtime@example-proj.iam", "worker-runtime@example-proj.iam"]);
    for (const members of ['api"; drop role x; --@example-proj.iam', "postgres", "a@b.iam"]) {
      expect(() => readMigrationConfig({ ...base, DRAFT_LOOP_RUNTIME_MEMBERS: members })).toThrow(
        WorkerConfigError,
      );
    }
  });
});

describe("worker pool sizes", () => {
  it("takes the deployment's pool sizes and refuses one outside 1 to 50", () => {
    expect(
      readWorkerConfig({
        ...env,
        DRAFT_LOOP_DATABASE_POOL_SIZE: "3",
        DRAFT_LOOP_QUEUE_POOL_SIZE: "1",
      }),
    ).toMatchObject({ databasePoolSize: 3, queuePoolSize: 1 });
    expect(() => readWorkerConfig({ ...env, DRAFT_LOOP_QUEUE_POOL_SIZE: "0" })).toThrow(
      WorkerConfigError,
    );
  });
});

describe("repository reads (#4201)", () => {
  it("are off by default and go through the page fetcher when one is named", () => {
    expect(readWorkerConfig(env).repositoryFacts).toBeUndefined();
    const on = { ...env, DRAFT_LOOP_REPOSITORY_FACTS: "on" };
    expect(readWorkerConfig(on).repositoryFacts).toEqual({ kind: "everyone" });
    const previewed = {
      ...env,
      DRAFT_LOOP_PREVIEW_FEATURES: "repository-facts",
      DRAFT_LOOP_PREVIEW_ORGANISATIONS: "org-a",
    };
    expect(readWorkerConfig(previewed).repositoryFacts).toEqual({
      kind: "preview",
      organisations: ["org-a"],
    });
    expect(() => readWorkerConfig({ ...previewed, DRAFT_LOOP_PREVIEW_ORGANISATIONS: "*" })).toThrow(
      WorkerConfigError,
    );
    expect(
      readWorkerConfig({ ...on, DRAFT_LOOP_PAGE_FETCHER_URL: "https://fetcher.example.test" }),
    ).toMatchObject({ pageFetcherUrl: "https://fetcher.example.test" });
    expect(readWorkerConfig(on).repositoryWatch).toBeUndefined();
    const watched = { ...on, DRAFT_LOOP_REPOSITORY_WATCH: "on" };
    expect(readWorkerConfig(watched).repositoryWatch).toEqual({});
    expect(
      readWorkerConfig({ ...watched, DRAFT_LOOP_REPOSITORY_FACTS: "off" }).repositoryWatch,
    ).toBeUndefined();
    expect(readWorkerConfig({ ...watched, DRAFT_LOOP_TENANT_ID: "owner" })).toMatchObject({
      repositoryWatch: { ownerTenantId: "owner" },
    });
    for (const wrong of [
      { DRAFT_LOOP_REPOSITORY_FACTS: "yes" },
      { DRAFT_LOOP_REPOSITORY_WATCH: "yes" },
      { DRAFT_LOOP_PAGE_FETCHER_URL: "https://user@fetcher.example.test/path" },
    ]) {
      expect(() => readWorkerConfig({ ...on, ...wrong })).toThrow(WorkerConfigError);
    }
  });
});
